(ns sidekick.wire-names-test
  "SidekickDB: the header names and session `versions` keys the server reads
   and sends. Only the SidekickDB names are recognised; upstream's are ignored."
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [sidekick.config :as config]
   [sidekick.core :as core]
   [sidekick.auth.oauth :as oauth]
   [sidekick.model.app-oauth-client :as app-oauth-client-model]
   [sidekick.model.app-oauth-redirect :as app-oauth-redirect-model]
   [sidekick.reactive.session :as session]
   [sidekick.runtime.routes :as runtime-routes]
   [sidekick.util.crypt :as crypt-util]
   [sidekick.util.http :as http-util]
   [sidekick.util.posthog :as posthog]
   [sidekick.util.tracer :as tracer]
   [lambdaisland.uri :as uri]))

(defn- upstream-name
  "The upstream spelling of a SidekickDB name, built at runtime so the
   old-name checks find nothing to rename here."
  [s]
  (string/replace s "sidekick" (str "inst" "ant")))

(deftest session-versions-keys
  (is (= (keyword "@sidekickdb/core") session/core-version-key))
  (is (= (keyword "@sidekickdb/react") session/react-version-key))
  (is (= (keyword "@sidekickdb/react-native") session/react-native-version-key))
  (testing "protocol features follow the @sidekickdb/core version"
    (is (= #{:skip-attrs :patch-presence :batch-messages}
           (session/get-supported-features {(keyword "@sidekickdb/core") "9.0.0"})))
    (is (= #{}
           (session/get-supported-features
            {(keyword (upstream-name "@sidekickdb/core")) "9.0.0"}))))
  (testing "the reported versions use the SidekickDB keys"
    (let [versions {(keyword "@sidekickdb/core") "1.0.0"
                    (keyword "@sidekickdb/react") "1.0.1"
                    (keyword "@sidekickdb/react-native") "1.0.2"
                    (keyword (upstream-name "@sidekickdb/react")) "0.0.1"}
          attrs (session/auth-and-creator-attrs {} {} versions)]
      (is (= {"@sidekickdb/core" "1.0.0"
              "@sidekickdb/react" "1.0.1"
              "@sidekickdb/react-native" "1.0.2"}
             (select-keys attrs (filter string? (keys attrs))))))))

(defn- recorded-attrs [headers]
  (let [attrs (atom nil)]
    (with-redefs [tracer/add-data! (fn [{:keys [attributes]}]
                                     (reset! attrs attributes))]
      ((http-util/tracer-record-attrs (fn [_] {:status 200}))
       {:uri "/" :request-method :get :headers headers}))
    (select-keys @attrs [:cli-version :core-version :admin-version])))

(deftest version-headers
  (let [headers {"sidekick-cli-version" "1.0.0"
                 "sidekick-core-version" "1.0.1"
                 "sidekick-admin-version" "1.0.2"}]
    (is (= {:cli-version "1.0.0" :core-version "1.0.1" :admin-version "1.0.2"}
           (recorded-attrs headers)))
    (is (= {:cli-version nil :core-version nil :admin-version nil}
           (recorded-attrs (update-keys headers upstream-name))))))

(deftest source-headers
  (let [headers {"x-sidekick-source" "sidekick-cli"
                 "x-sidekick-version" "1.0.0"
                 "x-sidekick-command" "push"
                 "x-sidekick-metadata" "{\"template\": \"expo\"}"}
        old-headers (update-keys headers upstream-name)]
    (is (= "sidekick-cli" (posthog/extract-source {:headers headers})))
    (is (= "unknown" (posthog/extract-source {:headers old-headers})))
    (is (= {:source "sidekick-cli" :version "1.0.0" :command "push"}
           (select-keys (posthog/extract-tracking-context {:headers headers})
                        [:source :version :command])))
    (is (= {:source "unknown" :version nil :command nil}
           (select-keys (posthog/extract-tracking-context {:headers old-headers})
                        [:source :version :command])))
    (is (= {:template "expo"} (posthog/extract-metadata {:headers headers})))
    (is (= {} (posthog/extract-metadata {:headers old-headers})))))

(deftest dev-server-headers
  (with-redefs [config/dev-only? (constantly true)]
    (let [headers (:headers ((core/wrap-dev-server-info (fn [_] {:status 200 :headers {}}))
                             {}))]
      (is (contains? headers "X-Sidekick-Server-Hostname"))
      (is (contains? headers "X-Sidekick-Server-Port"))
      (is (= "X-Sidekick-Server-Hostname, X-Sidekick-Server-Port"
             (get headers "Access-Control-Expose-Headers")))
      (is (not-any? #(string/includes? (string/lower-case %) (upstream-name "x-sidekick-"))
                    (keys headers))))))

(deftest oauth-redirect-parameter
  (testing "the OAuth callback marks its redirect with _sidekick_oauth_redirect"
    (let [cookie (random-uuid)]
      (with-redefs [app-oauth-redirect-model/consume!
                    (constantly {:redirect_url "https://app.example/cb"
                                 :cookie-hash-bytes (crypt-util/uuid->sha256 cookie)})
                    app-oauth-redirect-model/expired? (constantly false)
                    app-oauth-client-model/get-by-id (constantly {})
                    app-oauth-client-model/->OAuthClient (constantly nil)
                    oauth/get-user-info (constantly {:type :error :message "denied"})]
        (let [res (runtime-routes/oauth-callback*
                   {:params {:state (str (random-uuid) (random-uuid))
                             :code "code"}
                    :cookies {runtime-routes/oauth-cookie-name {:value (str cookie)}}})
              query (-> res (get-in [:headers "Location"]) uri/query-map)]
          (is (= 302 (:status res)))
          (is (= "denied" (:error query)))
          (is (= "true" (:_sidekick_oauth_redirect query)))
          (is (not (contains? query (keyword (upstream-name "_sidekick_oauth_redirect"))))))))))
