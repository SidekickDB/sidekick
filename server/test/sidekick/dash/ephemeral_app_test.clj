(ns sidekick.dash.ephemeral-app-test
  (:require
   [clojure.test :refer [deftest is testing]]
   [sidekick.dash.ephemeral-app :as ephemeral-app]
   [sidekick.flags :as flags]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.app :as app-model]
   [sidekick.reactive.ephemeral :as eph]
   [sidekick.util.env :as env]
   [sidekick.util.exception :as ex]
   [next.jdbc :as next-jdbc])
  (:import
   (io.github.bucket4j Bandwidth Bucket BucketConfiguration)
   (io.github.bucket4j.local LocalBucketBuilder)))

(defn- post! [req]
  (try
    (let [res (ephemeral-app/http-post-handler req)]
      (some-> res :body :app :id (#(app-model/delete-immediately-by-id! {:id %})))
      {:status (:status res)})
    (catch clojure.lang.ExceptionInfo e
      (let [data (ex-data (or (ex/find-sidekick-exception e) e))]
        {:type (::ex/type data)
         :message (::ex/message data)}))))

(def setting-vars #{"SIDEKICK_RUNTIME_MODE"
                    "SIDEKICK_TEMPORARY_APPS_ENABLED"
                    "SIDEKICK_TEMPORARY_APPS_RATE_LIMIT"
                    "SIDEKICK_TEMPORARY_APPS_MAX_COUNT"})

(def getenv env/getenv)

(defmacro with-settings
  "Runs body with the runtime mode and temporary-app variables taken from
   `env-vars` (others unchanged) and no stored flags but `flag-overrides`."
  [env-vars flag-overrides & body]
  `(with-redefs [env/getenv (fn [k#]
                              (if (contains? setting-vars k#)
                                (get ~env-vars k#)
                                (getenv k#)))
                 flags/query-result (constantly {})]
     (binding [flags/*flag-overrides* ~flag-overrides]
       ~@body)))

(def self-hosted {"SIDEKICK_RUNTIME_MODE" "self-hosted"})

(deftest create-is-denied-when-ephemeral-apps-are-disabled
  (binding [flags/*flag-overrides* {:ephemeral-apps-enabled false}]
    (try
      (ephemeral-app/http-post-handler {:body {:title "test-app"}})
      (is false "Expected temporary app creation to be denied")
      (catch clojure.lang.ExceptionInfo e
        (is (= ::ex/permission-denied
               (::ex/type (ex-data e))))))))

(deftest self-hosted-default-and-opt-in
  (testing "a self-hosted server with no stored flag refuses, naming the setting"
    (with-settings self-hosted nil
      (is (= {:type ::ex/permission-denied
              :message ephemeral-app/disabled-message}
             (post! {:body {:title "t"}})))
      (is (re-find #"Deployment Settings, Temporary apps"
                   ephemeral-app/disabled-message))))

  (testing "SIDEKICK_TEMPORARY_APPS_ENABLED=true turns them on"
    (with-settings (assoc self-hosted "SIDEKICK_TEMPORARY_APPS_ENABLED" "true") nil
      (is (= {:status 200} (post! {:body {:title "t"}})))))

  (testing "a stored false wins over the variable"
    (with-settings (assoc self-hosted "SIDEKICK_TEMPORARY_APPS_ENABLED" "true")
      {:ephemeral-apps-enabled false}
      (is (= ::ex/permission-denied (:type (post! {:body {:title "t"}}))))))

  (testing "a stored true wins over the self-hosted default"
    (with-settings self-hosted {:ephemeral-apps-enabled true}
      (is (= {:status 200} (post! {:body {:title "t"}})))))

  (testing "the default mode with no stored flag is unchanged"
    (with-settings {} nil
      (is (= {:status 200} (post! {:body {:title "t"}}))))))

(defn- local-rate-limiter
  "Stands in for the Hazelcast-backed limiter with in-memory buckets."
  []
  (let [buckets (atom {})]
    {:get-bucket-with-config
     (fn [k config-fn]
       (or (get @buckets k)
           (let [^LocalBucketBuilder builder (Bucket/builder)]
             (doseq [^Bandwidth bandwidth (.getBandwidths ^BucketConfiguration (config-fn))]
               (.addLimit builder bandwidth))
             (get (swap! buckets assoc k (.build builder)) k))))}))

(deftest ip-rate-limit
  (let [limiter (local-rate-limiter)]
    (with-redefs [eph/get-rate-limit (constantly limiter)]
      (with-settings {} {:ephemeral-app-ip-rate-limit {"capacity" 2
                                                       "windowMinutes" 60}}
        (let [req {:body {:title "t"}
                   :headers {"x-forwarded-for" "203.0.113.7"}}]
          (is (= {:status 200} (post! req)))
          (is (= {:status 200} (post! req)))
          (let [{:keys [type message]} (post! req)]
            (is (= ::ex/rate-limited type))
            (is (re-find #"ephemeral-app-ip-rate-limit" message))
            (is (re-find #"The limit is 2 every 60 minutes" message))))
        (testing "another address has its own bucket"
          (is (= {:status 200}
                 (post! {:body {:title "t"}
                         :headers {"x-forwarded-for" "203.0.113.8"}}))))))))

(deftest live-app-cap
  (with-settings {} nil
    (let [existing (ephemeral-app/count-live (aurora/conn-pool :read))
          app (ephemeral-app/create! {:title "fills-the-cap"})]
      (try
        (binding [flags/*flag-overrides* {:ephemeral-apps-max-count (inc existing)}]
          (let [{:keys [type message]} (post! {:body {:title "t"}})]
            (is (= ::ex/validation-failed type))
            (is (re-find #"ephemeral-apps-max-count" message))))
        (binding [flags/*flag-overrides* {:ephemeral-apps-max-count (+ 2 existing)}]
          (is (= {:status 200} (post! {:body {:title "t"}}))))
        (finally
          (app-model/delete-immediately-by-id! {:id (:id app)}))))))

(defn- holding-cap-lock
  "Runs `f` while another connection holds the cap lock."
  [f]
  (let [locked (promise)
        release (promise)
        holder (future
                 (next-jdbc/with-transaction [conn (aurora/conn-pool :write)]
                   (sql/execute-one! conn ["SELECT pg_advisory_xact_lock(hashtext(?))"
                                           "sidekick-ephemeral-apps-max-count"])
                   (deliver locked true)
                   @release))]
    (try
      (is (deref locked 10000 false) "the other connection took the lock")
      (f)
      (finally
        (deliver release true)
        @holder))))

(defn- elapsed-ms [f]
  (let [start (System/nanoTime)]
    (f)
    (/ (- (System/nanoTime) start) 1e6)))

(deftest full-cap-refuses-without-the-lock
  (with-settings {} nil
    (let [existing (ephemeral-app/count-live (aurora/conn-pool :read))
          lock-calls (atom 0)
          real-lock-cap! ephemeral-app/lock-cap!]
      (binding [flags/*flag-overrides* {:ephemeral-apps-max-count (max 1 existing)}]
        (with-redefs [ephemeral-app/lock-cap! (fn [conn]
                                                (swap! lock-calls inc)
                                                (real-lock-cap! conn))]
          (let [app (when (zero? existing) (ephemeral-app/create! {:title "fills-the-cap"}))]
            (try
              (testing "concurrent refusals never take the lock"
                (let [results (doall (pmap (fn [_] (post! {:body {:title "t"}})) (range 8)))]
                  (is (every? #(= ::ex/validation-failed (:type %)) results))
                  (is (zero? @lock-calls))))
              (testing "and do not wait for a lock another connection holds"
                (holding-cap-lock
                 (fn []
                   (is (< (elapsed-ms #(is (= ::ex/validation-failed
                                              (:type (post! {:body {:title "t"}})))))
                          (double ephemeral-app/lock-timeout-ms))))))
              (finally
                (some-> app :id (#(app-model/delete-immediately-by-id! {:id %})))))))))))

(deftest busy-cap-lock-asks-to-retry
  (with-settings {} nil
    (with-redefs [ephemeral-app/lock-timeout-ms 200]
      (holding-cap-lock
       (fn []
         (let [{:keys [type message]} (post! {:body {:title "t"}})]
           (is (= ::ex/rate-limited type))
           (is (re-find #"Try again" message))))))))

(deftest concurrent-creates-stop-at-the-cap
  (with-settings {} nil
    (let [existing (ephemeral-app/count-live (aurora/conn-pool :read))
          created (atom [])]
      (binding [flags/*flag-overrides* {:ephemeral-apps-max-count (+ existing 3)}]
        (try
          (let [results (doall (pmap (fn [_]
                                       (try
                                         (let [res (ephemeral-app/http-post-handler {:body {:title "t"}})]
                                           (swap! created conj (-> res :body :app :id))
                                           :created)
                                         (catch clojure.lang.ExceptionInfo _ :refused)))
                                     (range 20)))]
            (is (= 3 (count (filter #{:created} results))))
            (is (= (+ existing 3) (ephemeral-app/count-live (aurora/conn-pool :read)))))
          (finally
            (doseq [id @created]
              (app-model/delete-immediately-by-id! {:id id}))))))))
