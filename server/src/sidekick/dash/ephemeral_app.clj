(ns sidekick.dash.ephemeral-app
  (:require
   [chime.core :as chime-core]
   [sidekick.config :as config]
   [sidekick.flags :as flags]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.app :as app-model]
   [sidekick.model.app-admin-token :as app-admin-token-model]
   [sidekick.model.sidekick-user :as sidekick-user-model]
   [sidekick.model.rule :as rule-model]
   [sidekick.model.schema :as schema-model]
   [sidekick.rate-limit :as rate-limit]
   [sidekick.reactive.ephemeral :as eph]
   [sidekick.util.date :as date]
   [sidekick.util.exception :as ex]
   [sidekick.util.lang :as lang]
   [sidekick.util.string :as string-util]
   [sidekick.util.posthog :as posthog]
   [sidekick.util.tracer :as tracer]
   [sidekick.util.uuid :as uuid-util]
   [ring.util.http-response :as response]
   [next.jdbc :as next-jdbc]
   [clojure.walk :as w])
  (:import
   (java.time Instant Period ZonedDateTime)
   (java.time.temporal ChronoUnit)
   (java.util Date)
   (org.postgresql.util PSQLException)))

;; SidekickDB: the creator is found by the id migration 62 seeds it with
;; (upstream: by its address, which migration 128 changes).
(def ephemeral-creator-id (if (= (config/get-env) :dev)
                            #uuid "dda67f26-6962-479e-b476-60e4b6963b74"
                            #uuid "ee25bd4e-b968-4c1c-bde4-df046ef0dade"))

(def ephemeral-creator
  (delay
    (sidekick-user-model/get-by-id {:id ephemeral-creator-id})))

(defn create-with-id!
  [{:keys [id title]}]
  (app-model/create!
   {:id id
    :title title
    :creator-id (:id @ephemeral-creator)
    :admin-token (random-uuid)}))


(defn create!
  [{:keys [title]}]
  (create-with-id! {:id (random-uuid)
                    :title title}))

(def expiration-days 14)

(defn app-expires-ms [app]
  (-> app
      ^Date (:created_at)
      (.toInstant)
      (.plus (long expiration-days) ChronoUnit/DAYS)
      (.toEpochMilli)))

;; -----------
;; HTTP Handler

;; SidekickDB: creating temporary apps can be turned off (the default on a
;; self-hosted server, see config/temporary-apps-enabled-default). While it is
;; on, each client IP may create `ephemeral-app-ip-rate-limit` apps per window
;; and at most `ephemeral-apps-max-count` temporary apps exist at once.
(def disabled-message
  (str "Temporary apps are turned off on this server. An operator can turn"
       " them on in Deployment Settings, Temporary apps."))

(defn assert-enabled! []
  (when-not (flags/ephemeral-apps-enabled?)
    (ex/throw+ {::ex/type ::ex/permission-denied
                ::ex/message disabled-message
                ::ex/hint {:expected :ephemeral-app-creation
                           :setting "ephemeral-apps-enabled"}})))

;; Shares the per-IP buckets machinery across apps, like the backup limit in
;; sidekick.dash.routes; the bucket name keeps the two apart.
(def ip-rate-limit-app-id #uuid "00000000-0000-0000-0000-000000000000")

(defn ->rate-limit-config [{:keys [capacity window-minutes]}]
  {"limits" [{"capacity" capacity
              "refill" {"period" (str window-minutes " minutes")
                        "amount" capacity
                        "type" "greedy"}}]})

(defn check-ip-rate-limit!
  "Takes one token from the client IP's bucket, or throws a rate-limited
   error that names the limit. No-op when the rate limiter isn't running
   (e.g. tests)."
  [ip]
  (when-let [rate-limiter (when ip (eph/get-rate-limit))]
    (let [{:keys [capacity window-minutes] :as limit} (flags/ephemeral-app-ip-rate-limit)]
      (when-let [retry-at (rate-limit/consume-user-rate-limit-retry-at
                           rate-limiter
                           {:app-id ip-rate-limit-app-id
                            :bucket-name "ephemeral-app-ip"
                            :bucket-key ip
                            :config (->rate-limit-config limit)})]
        (ex/throw-rate-limited-until!
         (str "Too many temporary apps were created from your address. The limit is "
              capacity " every " window-minutes (if (= 1 window-minutes) " minute" " minutes")
              " (flag ephemeral-app-ip-rate-limit or SIDEKICK_TEMPORARY_APPS_RATE_LIMIT)."
              " Try again in " (max 1 (ex/retry-after-seconds retry-at)) " seconds.")
         retry-at)))))

(defn count-live
  "Temporary apps that exist now: owned by the temporary-app creator and not
   deleted."
  [conn]
  (:count (sql/select-one ::count-live
                          conn
                          ["SELECT count(*) AS count FROM apps
                             WHERE creator_id = ?::uuid
                               AND deletion_marked_at IS NULL"
                           (:id @ephemeral-creator)])))

(defn- throw-cap-reached! [max-count]
  (ex/throw+ {::ex/type ::ex/validation-failed
              ::ex/message (str "This server already has its maximum of " max-count
                                " temporary apps (flag ephemeral-apps-max-count or"
                                " SIDEKICK_TEMPORARY_APPS_MAX_COUNT)."
                                " Try again after older temporary apps expire.")
              ::ex/hint {:data-type :ephemeral-app
                         :max-count max-count}}))

(def lock-timeout-ms
  "How long a request waits for the cap lock before it is asked to retry."
  3000)

(defn- lock-timeout? [e]
  (some #(and (instance? PSQLException %)
              (= "55P03" (PSQLException/.getSQLState %)))
        (take-while some? (iterate ex-cause e))))

(defn lock-cap!
  "Takes the transaction-level advisory lock that serialises the cap's count
   and insert across requests and server nodes, waiting at most
   `lock-timeout-ms`."
  [conn]
  (sql/do-execute! ::lock-cap-timeout conn
                   [(str "SET LOCAL lock_timeout = " (long lock-timeout-ms))])
  (try
    (sql/execute-one! ::lock-cap
                      conn
                      ["SELECT pg_advisory_xact_lock(hashtext(?))"
                       "sidekick-ephemeral-apps-max-count"])
    (catch Exception e
      (if (lock-timeout? e)
        (ex/throw-rate-limited-until!
         "The server is busy creating temporary apps. Try again in a few seconds."
         (.plusMillis (Instant/now) (long lock-timeout-ms)))
        (throw e)))))

(defn create-within-cap!
  "Like `create!`, but throws a validation error that names the limit when
   `ephemeral-apps-max-count` temporary apps already exist. A full cap is
   refused from a count without the lock, so refused requests hold no write
   connection; below the cap, the count is repeated under `lock-cap!` and the
   insert happens in the same transaction, so concurrent requests cannot go
   over it."
  [{:keys [title]}]
  (let [max-count (flags/ephemeral-apps-max-count)]
    (when (>= (count-live (aurora/conn-pool :read)) max-count)
      (throw-cap-reached! max-count))
    (next-jdbc/with-transaction [conn (aurora/conn-pool :write)]
      (lock-cap! conn)
      (when (>= (count-live conn) max-count)
        (throw-cap-reached! max-count))
      (app-model/create! conn {:id (random-uuid)
                               :title title
                               :creator-id (:id @ephemeral-creator)
                               :admin-token (random-uuid)}))))

(defn http-post-handler [req]
  (assert-enabled!)
  (check-ip-rate-limit! (posthog/extract-client-ip req))
  (let [title (ex/get-param! req [:body :title] string-util/coerce-non-blank-str)
        schema (get-in req [:body :schema])
        rules-code (ex/get-optional-param! req [:body :rules :code] w/stringify-keys)
        _ (when rules-code
            (ex/assert-valid! :rule rules-code (rule-model/validation-errors
                                                rules-code)))
        app (create-within-cap! {:title title})]
    (when rules-code
      (rule-model/put! {:app-id (:id app)
                        :code rules-code}))
    (when schema
      (->> schema
           (schema-model/plan! {:app-id (:id app)
                                :check-types? true
                                :background-updates? false})
           (schema-model/apply-plan! (:id app))))
    (posthog/track! req
                    "app:create-ephemeral"
                    {:app-id (str (:id app))})
    (response/ok {:app app
                  :expires_ms (app-expires-ms app)})))

(comment
  (http-post-handler {:body {:title "my-app"}})
  (http-post-handler {:body {:title "my-app"
                             :rules {:code {:ns {:bind ["auth"]}}}}}))

(defn http-get-handler [req]
  (let [app-id (ex/get-param! req [:params :app_id] uuid-util/coerce)
        {app-creator-id :creator_id :as app} (app-model/get-by-id! {:id app-id})]
    (ex/assert-permitted!
     :ephemeral-app?
     app-id
     (= (:id @ephemeral-creator) app-creator-id))
    (response/ok {:app app
                  :expires_ms (app-expires-ms app)})))

(comment
  (def res (http-post-handler {:body {:title "my-app"}}))
  (http-get-handler {:params {:app_id (-> res :body :app :id str)}}))

(defn http-status-post-handler
  "Lets sandboxes toggle maintenance mode on an ephemeral app."
  [req]
  (let [app-id (ex/get-param! req [:params :app_id] uuid-util/coerce)
        {app-creator-id :creator_id} (app-model/get-by-id! {:id app-id})
        _ (ex/assert-permitted!
           :ephemeral-app?
           app-id
           (= (:id @ephemeral-creator) app-creator-id))
        admin-token (ex/get-param! req [:body :admin-token] uuid-util/coerce)
        _ (app-admin-token-model/fetch! {:app-id app-id
                                         :token admin-token})
        status (ex/get-param! req [:body :status] app-model/coerce-status)]
    (app-model/set-status! {:app-id app-id
                                   :status status})
    (response/ok {:status (name status)})))

;; ----------- 
;; Sweeper 

(defn period []
  (let [now (date/et-now)
        five-am (-> now
                    (.withHour 5)
                    (.withMinute 0))
        periodic-seq (chime-core/periodic-seq
                      five-am
                      (Period/ofDays 1))]

    (->> periodic-seq
         (filter (fn [x] (ZonedDateTime/.isAfter x now))))))

(comment
  (first (period)))

(defn sweep-for-apps-created-before [created-before]
  (let [app-ids (app-model/get-app-ids-created-before {:creator-id (:id @ephemeral-creator)
                                                       :created-before created-before})]
    (tracer/add-data!
     {:attributes
      {:created-before created-before
       :num-apps (count app-ids)}})
    (when (seq app-ids)
      (app-model/delete-by-ids! {:creator-id (:id @ephemeral-creator)
                                 :ids app-ids}))))

(defn handle-sweep [_]
  (when-not (flags/failing-over?)
    (tracer/with-span! {:name "ephemeral-app-sweeper/sweep"}
      (sweep-for-apps-created-before
       (-> (date/et-now)
           ;; give 1 extra day as a grace period
           (.minusDays (inc expiration-days))
           (.toInstant))))))

(defn start []
  (tracer/record-info! {:name "ephemeral-app-sweeper/schedule"})
  (def schedule
    (chime-core/chime-at (period) handle-sweep)))

(defn stop []
  (lang/close schedule))

(defn restart []
  (stop)
  (start))

(defn before-ns-unload []
  (stop))

(defn after-ns-reload []
  (start))

(comment
  (def res (http-post-handler {:body {:title "my-app"}}))
  (def ex-app (:app (:body res)))
  (= (:creator_id ex-app) (:id @ephemeral-creator))
  (sweep-for-apps-created-before (.toInstant (date/et-now)))
  (sweep-for-apps-created-before (.toInstant (.minusHours (date/et-now) 4))))
