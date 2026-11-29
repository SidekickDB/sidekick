(ns sidekick.scripts.analytics
  (:require
   [chime.core :as chime-core]
   [clojure.tools.logging :as log]
   [hiccup2.core :as h]
   [sidekick.config :as config]
   [sidekick.flags :as flags :refer [get-emails]]
   [sidekick.grab :as grab]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.postmark :as postmark]
   [sidekick.util.date :as date]
   [sidekick.util.lang :as lang])
  (:import
   (java.time LocalDate Period Instant ZonedDateTime)))

;; SidekickDB: the totals leave out the test, team and friend accounts of the
;; config app's email flags, as daily_metrics.clj does (upstream: three of its
;; own addresses written into the SQL). Power users count; only the
;; leaderboard leaves them out (excluded-emails).
(defn count-excluded-emails []
  (let [{:keys [test team friend]} (get-emails)]
    (vec (concat test team friend))))

(defn- count-excluded-emails-param []
  (with-meta (count-excluded-emails) {:pgtype "text[]"}))

(defn get-num-users
  "Total number of users, without the excluded accounts"
  []
  (:count (sql/select-one (aurora/conn-pool :read)
                          ["SELECT COUNT(*) as count FROM sidekick_users
                             WHERE email NOT IN (SELECT unnest(?::text[]))"
                           (count-excluded-emails-param)])))

(defn get-num-users-yday
  "Number of users who signed up yesterday"
  []
  (:count (sql/select-one (aurora/conn-pool :read) ["SELECT COUNT(*) as count
                                            FROM sidekick_users
                                            WHERE created_at::date >= (current_date - 1)"])))

(defn get-num-apps []
  (:count (sql/select-one
           (aurora/conn-pool :read)
           ["select count(*)
              from apps a join sidekick_users u on a.creator_id = u.id
              where u.email not in (SELECT unnest(?::text[]))"
            (count-excluded-emails-param)])))

(defn get-num-apps-yday []
  (:count (sql/select-one
           (aurora/conn-pool :read)
           ["select count(*) from apps a join sidekick_users u on a.creator_id = u.id
              where u.email not in (SELECT unnest(?::text[]))
              and a.created_at::date >= current_date - 1;"
            (count-excluded-emails-param)])))

(defn get-email-app-creators-yday []
  (sql/select
   (aurora/conn-pool :read)
   ["SELECT distinct(u.email) from apps a join sidekick_users u on a.creator_id = u.id
      where a.created_at::date >= current_date - 1;"]))

(defn excluded-emails []
  (let [{:keys [test team friend power-user]} (get-emails)]
    (vec (concat test team friend power-user))))

(defn top-recent-users []
  (sql/select
   (aurora/conn-pool :read)
   ["WITH app_counts AS (
     SELECT app_id, COUNT(*) as app_count
       FROM triples t
       WHERE to_timestamp(created_at / 1000)::date >= NOW() - INTERVAL '14 days'
       GROUP BY app_id
     ), sidekick_users AS (
       SELECT * FROM sidekick_users
       WHERE email NOT IN (SELECT unnest(?::text[]))
     ) SELECT iu.email, a.title, ac.app_count as n
     FROM apps a
     JOIN app_counts ac ON a.id = ac.app_id
     JOIN sidekick_users iu ON a.creator_id = iu.id
     ORDER BY ac.app_count DESC;"
    (with-meta (excluded-emails) {:pgtype "text[]"})]))

(defn get-num-triples []
  (:count
   (sql/select-one (aurora/conn-pool :read)
                   ["WITH filtered_users AS (
                       SELECT id FROM sidekick_users
                       WHERE email NOT IN (SELECT unnest(?::text[]))
                     ) SELECT COUNT(*) from triples t
                     JOIN apps a ON t.app_id = a.id
                     JOIN filtered_users fu ON a.creator_id = fu.id"
                    (count-excluded-emails-param)])))

(comment
  (get-num-users)
  (get-num-users-yday)
  (get-num-apps)
  (get-num-users-yday)
  (get-num-triples))

;; --------
;; Email

(defn build-data []
  {:num-users (get-num-users)
   :new-users (get-num-users-yday)
   :num-apps (get-num-apps)
   :new-apps (get-num-apps-yday)
   :num-triples (get-num-triples)
   :new-emails (get-email-app-creators-yday)})

(comment
  (build-data))

(defn metric-row [label value]
  [:p {:style "margin:0;padding:0"} label ": " value])

(defn email-row [{:keys [email]}]
  [:p {:style "margin:0;padding:0"} email])

(defn top-table []
  [:table {:style "text-align:left"}
   [:thead
    [:tr
     [:th {:style "width:120px;"} "email"]
     [:th {:style "width:120px;"} "app"]
     [:th {:style "width:50px"} "num-triples"]]]
   [:tbody
    (for [{:keys [email title n]} (take 10 (top-recent-users))]
      [:tr
       [:td {:style "width:120px;"} email]
       [:td {:style "width:120px;"} title]
       [:td {:style "width:100px"} n]])]])

(comment
  (top-table))

(defn html-body [{:keys [num-triples num-users new-users num-apps new-apps new-emails]}]
  (h/html
   [:h2 "Analytics for: " (date/numeric-date-str (LocalDate/now))]
   (metric-row "num-triples" num-triples)
   (metric-row "num-users" num-users)
   (metric-row "new-users" new-users)
   (metric-row "num-apps" num-apps)
   (metric-row "new-apps" new-apps)
   [:h3 "Transactors Leaderboard"] (top-table)
   [:h3 "Users who made new apps"]
   (for [email new-emails]
     (email-row email))))

(comment
  (html-body (build-data)))

;; SidekickDB: the summary goes from the operator's dashboard sender
;; (SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL, _NAME) to the superuser
;; (SIDEKICK_SUPERUSER_EMAIL); upstream sent it between its own addresses.
;; nil when either is unset, and then nothing is sent.
(defn email-addresses []
  (let [{:keys [email] :as sender} (config/dashboard-email-sender)
        to (config/superuser-email)]
    (when (and email to)
      {:from (postmark/structured->email-str sender)
       :to to})))

(defn prepare-email []
  (when-let [addresses (email-addresses)]
    (let [report-date (date/numeric-date-str (LocalDate/now))]
      (assoc addresses
             :subject (str "SidekickDB Summary: " report-date)
             :html (postmark/standard-body (html-body (build-data)))))))

(defn period []
  (let [now (date/et-now)
        four-am (-> now
                    (.withHour 4)
                    (.withMinute 0))
        periodic-seq (chime-core/periodic-seq
                      four-am
                      (Period/ofDays 1))]

    (->> periodic-seq
         (filter (fn [x] (ZonedDateTime/.isAfter x now))))))

(defn handle-email [_]
  (when (flags/toggled? :daily-analytics-email-enabled? false)
    (let [date-str (date/numeric-date-str (LocalDate/now))]
      (grab/run-once!
       (str "analytics-" date-str)
       (fn []
         (if-let [email (prepare-email)]
           (do (log/infof "Sending analytics email %s" date-str)
               (postmark/send! email))
           (log/infof "Not sending analytics email %s: SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL or SIDEKICK_SUPERUSER_EMAIL is unset" date-str)))))))

(comment
  (chime-core/chime-at [(Instant/now)] handle-email))

(defn start []
  (log/info "Starting analytics daemon")
  (def schedule
    (chime-core/chime-at (period) handle-email)))

(defn stop []
  (lang/close schedule))

(defn restart []
  (stop)
  (start))
