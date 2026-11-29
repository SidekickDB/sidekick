(ns sidekick.dash.removed-routes-test
  "Routes SidekickDB removed from upstream's server stay removed."
  (:require
   [clojure.java.io :as io]
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [sidekick.core :as core]
   [sidekick.dash.routes :as dash-routes]
   [sidekick.util.exception :as ex]
   [sidekick.util.http :as http-util]
   [sidekick.util.tracer :as tracer])
  (:import
   (java.security MessageDigest)))

(defn- sha256 [^String s]
  (let [digest (.digest (MessageDigest/getInstance "SHA-256")
                        (.getBytes s "UTF-8"))]
    (string/join (map #(format "%02x" (bit-and % 0xff)) digest))))

;; SHA-256 of the access key the removed session-count WebSocket accepted.
;; Only the hash is kept here, so the key itself does not reappear.
(def removed-key-sha256
  "c2637dc705fe0bd0c1bce8d3dc42d4be8901943b541a39aadfa70d4011af008d")

(deftest session-counts-route-is-gone
  (testing "GET /dash/session_counts matches no route"
    (is (nil? (dash-routes/routes {:request-method :get
                                   :uri "/dash/session_counts"
                                   :headers {}}))))
  (testing "the session counter namespace is not on the classpath"
    (is (nil? (io/resource "sidekick/session_counter.clj")))))

(deftest ws-playground-route-is-gone
  (testing "GET /dash/ws_playground matches no route"
    (is (nil? (dash-routes/routes {:request-method :get
                                   :uri "/dash/ws_playground"
                                   :headers {}})))))

;; The wind-down ("sunset") of upstream's hosted service: its operator endpoints and its
;; namespace are removed.
(deftest sunset-routes-are-gone
  (doseq [[method uri] [[:get "/dash/sunset"]
                        [:post "/dash/sunset"]
                        [:get "/dash/sunset/billing"]
                        [:post "/dash/sunset/cancel_subscriptions"]]]
    (testing (str (name method) " " uri " matches no route")
      (is (nil? (dash-routes/routes {:request-method method
                                     :uri uri
                                     :headers {}}))))
    (testing (str (name method) " " uri " is a 404 from the server")
      (is (= 404 (:status ((core/handler) {:request-method method
                                           :uri uri
                                           :headers {}}))))))
  (testing "the sunset namespace is not on the classpath"
    (is (nil? (io/resource "sidekick/sunset.clj")))))

(deftest no-source-holds-the-removed-key
  (let [uuid-re #"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
        files (->> (file-seq (io/file "src"))
                   (filter #(re-find #"\.(clj|cljc|java)$" (.getName ^java.io.File %))))]
    (is (seq files) "found no server sources; run from the server directory")
    (doseq [^java.io.File f files
            uuid (distinct (re-seq uuid-re (slurp f)))]
      (is (not= removed-key-sha256 (sha256 uuid))
          (str (.getPath f) " contains the removed access key")))))

;; upstream's getadb.com service and the debug page of its own dashboard: the
;; routes, the namespace and the error hint that linked to the page are removed.
(deftest getadb-and-debug-uri-are-gone
  (doseq [[method uri] [[:post "/dash/apps/get_a_db"]
                        [:get "/dash/apps/get_a_db/00000000-0000-0000-0000-000000000000"]
                        [:get "/dash/admin-debug-uri"]]]
    (testing (str (name method) " " uri " matches no route")
      (is (nil? (dash-routes/routes {:request-method method
                                     :uri uri
                                     :headers {}})))))
  (testing "the getadb namespace is not on the classpath"
    (is (nil? (io/resource "sidekick/dash/get_a_db.clj"))))
  (testing "no tracer function builds a debug page link"
    (is (nil? (resolve 'sidekick.util.tracer/span-uri))))
  (testing "an internal error's hint has no :debug-uri"
    (let [handler (http-util/wrap-errors
                   (fn [_] (ex/throw+ {::ex/type ::ex/socket-error
                                       ::ex/message "boom"
                                       ::ex/hint {:a 1}})))
          crash (http-util/wrap-errors (fn [_] (throw (Exception. "boom"))))]
      (tracer/with-span! {:name "removed-routes-test"}
        (let [{:keys [status body]} (handler {})]
          (is (= 500 status))
          (is (= {:a 1} (:hint body))))
        (let [{:keys [status body]} (crash {})]
          (is (= 500 status))
          (is (not (contains? body :hint)))
          (is (= :unknown (:type body))))))))
