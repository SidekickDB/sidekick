(ns sidekick.old-env-names-test
  "SidekickDB: the startup warning for old environment variable names.
   Temporary, deleted with old_env_names.clj."
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [clojure.tools.logging.test :as log-test]
   [sidekick.config :as config]
   [sidekick.old-env-names :as old-env-names]
   [sidekick.util.env :as env]))

;; The prefix from before the rename, spelled in two parts so that the rename
;; leaves it alone.
(def old (str "INSTANT" "_"))

(defn- logged [env]
  (log-test/with-log
    (old-env-names/warn! env)
    (mapv (juxt :level :message) (log-test/the-log))))

(deftest warns-and-does-not-read-the-old-name
  (let [env {(str old "RUNTIME_MODE") "self-hosted"}]
    (testing "the warning names the old variable and its new name, not the value"
      (let [lines (logged env)]
        (is (= [[:warn (str old "RUNTIME_MODE is set but ignored; "
                            "rename it to SIDEKICK_RUNTIME_MODE")]]
               lines))
        (is (not-any? #(string/includes? (second %) "self-hosted") lines))))
    (testing "the server runs with the default runtime mode"
      (with-redefs [env/getenv (partial get env)]
        (is (nil? (config/runtime-mode-value)))
        (is (not (config/self-hosted?)))))))

(deftest framework-prefixes
  (is (= [[:warn (str "NEXT_PUBLIC_" old "APP_ID is set but ignored; "
                      "rename it to NEXT_PUBLIC_SIDEKICK_APP_ID")]
          [:warn (str "VITE_" old "APP_ID is set but ignored; "
                      "rename it to VITE_SIDEKICK_APP_ID")]]
         (logged {(str "VITE_" old "APP_ID") "secret-value"
                  (str "NEXT_PUBLIC_" old "APP_ID") "secret-value"}))))

(deftest nothing-without-old-names
  (is (= [] (logged {"SIDEKICK_RUNTIME_MODE" "self-hosted"
                     "SIDEKICK_NREPL" "true"
                     "PATH" "/bin"
                     (str "MY_" old "X") "1"
                     (str "INSTANT" "LY_X") "1"
                     old "1"})))
  (is (= [] (logged {}))))
