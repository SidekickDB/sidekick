(ns tasks
  (:require [tool]
            [clojure.java.io :as io]
            [clojure.java.process :as process]
            [sidekick.util.crypt :as crypt-util]
            [sidekick.config-edn :as config-edn]
            [sidekick.config :as config]
            [sidekick.config-app :as config-app]
            [sidekick.data.constants :refer [test-user-id]]
            [sidekick.jdbc.sql :as sql]
            [sidekick.model.app :as app-model]
            [sidekick.model.sidekick-user :as sidekick-user-model]
            [sidekick.util.tracer :as tracer]
            [lambdaisland.uri :as uri]
            [next.jdbc :as next-jdbc]
            [next.jdbc.connection :refer [jdbc-url]])
  (:import (java.io BufferedReader InputStreamReader)
           (sun.misc Signal SignalHandler)))

(defn read-input ^String []
  (let [reader (BufferedReader. (InputStreamReader. System/in))]
    (.readLine reader)))

(defn setup-signal-handler []
  (Signal/handle (Signal. "INT")
                 (proxy [SignalHandler] []
                   (handle [_] (System/exit 0)))))

(defn println-err
  "Use println-err for system messages to allow piping in the shell."
  [& more]
  (binding [*out* *err*]
    (apply println more)))

(defn encrypt-config-secret
  "Encrypts secret with the public key. Used for encrypting
   config secrets."
  [{:keys [env]}]
  (setup-signal-handler)
  (println-err "Paste in your secret (enter to continue):")
  (crypt-util/register-hybrid)
  (let [secret (.getBytes (read-input))
        config (config-edn/read-config env)
        hybrid (crypt-util/get-hybrid-encrypt-primitive (:hybrid-keyset config))
        ciphertext (crypt-util/hybrid-encrypt
                    hybrid
                    {:plaintext secret
                     :associated-data config-edn/associated-data})
        cipherhex (crypt-util/bytes->hex-string ciphertext)]

    (println-err "Your encrypted secret (also copied to your clipboard):")
    (tool/copy cipherhex)
    (println cipherhex)))

;; OSS bootstrap

(def override-config-path
  "resources/config/override.edn")

(defn jdbc-url->postgres-url [url & params]
  (let [{:keys [host port path query]} (uri/parse (subs url (count "jdbc:")))
        {:keys [user username password]} (uri/query-string->map query)]
    (uri/uri-str (merge {:scheme "postgresql"
                         :host host
                         :port port
                         :user (or user username)
                         :password password
                         :path path}
                        (when params
                          {:query (uri/map->query-string (first params))})))))

(defn oss-override-config
  "A fresh OSS override config with newly generated keys."
  []
  (crypt-util/register-aead)
  (crypt-util/register-signature)
  {:aead-keyset {:encrypted? false
                 :json (crypt-util/generate-unencrypted-aead-keyset)}
   :webhook-keyset {:encrypted? false
                    :json (crypt-util/generate-webhook-signing-key)}})

(defn generate-override-config
  "Writes a fresh OSS override config. Set OVERRIDE_CONFIG_PATH to write outside
  resources/config/override.edn, e.g. when creating a Docker Swarm secret."
  [_args]
  (let [path (or (System/getenv "OVERRIDE_CONFIG_PATH")
                 override-config-path)]
    (io/make-parents path)
    (println "Writing config file to" path)
    (spit path (pr-str (oss-override-config)))))

(defn ensure-override-config
  "Creates an OSS override config when one does not exist."
  []
  (when-not (io/resource "config/override.edn")
    (generate-override-config nil)))

(defn migrate-database []
  (config/init)
  (let [database-url (-> (config/get-aurora-config)
                         (jdbc-url)
                         (jdbc-url->postgres-url {:sslmode "disable"}))]
    (process/exec "migrate"
                  "-database" database-url
                  "-path" "resources/migrations"
                  "up")))

;; SidekickDB: the users the migrations seed, by the ids they seed them with
;; (34, 61, 62, 63 and 105), since migration 128 moves their addresses to
;; sidekick.invalid (upstream: by address).
(def ^:private self-hosted-bundled-user-ids
  [#uuid "e1111111-1111-1111-1111-111111111ca7"
   test-user-id
   #uuid "dda67f26-6962-479e-b476-60e4b6963b74"
   #uuid "ee25bd4e-b968-4c1c-bde4-df046ef0dade"
   #uuid "6f0f64c9-207f-4b35-aec7-82739dcde58e"
   ;; SidekickDB: upstream's getadb service is removed, but migration 105
   ;; still seeds its creator, so that login stays disabled.
   #uuid "9bacaf3d-0c7d-46e6-bb1b-4b9fdb9c5b61"])

(defn- disable-self-hosted-bundled-user-logins! []
  (let [configured-superuser-email (config/superuser-email)]
    (next-jdbc/with-transaction [conn (config/get-aurora-config)]
      ;; A seeded user whose address is the configured superuser's keeps its
      ;; login.
      (doseq [user-id self-hosted-bundled-user-ids]
        (sql/execute-one!
         conn
         ["INSERT INTO user_flags (id, user_id, flag_name)
           SELECT gen_random_uuid(), id, 'dashboard-login-disabled'
           FROM sidekick_users
           WHERE id = ?::uuid
             AND email IS DISTINCT FROM ?
           ON CONFLICT (user_id, flag_name) DO NOTHING"
          user-id configured-superuser-email]))
      (when configured-superuser-email
        (sql/execute-one!
         conn
         ["DELETE FROM user_flags
           USING sidekick_users
           WHERE user_flags.user_id = sidekick_users.id
             AND user_flags.flag_name = 'dashboard-login-disabled'
             AND sidekick_users.email = ?"
          configured-superuser-email])))))

(defn bootstrap-config-app! []
  (next-jdbc/with-transaction [conn (config/get-aurora-config)]
    (sql/execute-one!
     ::bootstrap-config-app-lock
     conn
     ["SELECT pg_advisory_xact_lock(hashtext(?))"
      "sidekick-config-bootstrap"])
    (let [email (config/superuser-email)
          user (if email
                 (or (sidekick-user-model/get-by-email conn {:email email})
                     (sidekick-user-model/create!
                      conn
                      {:id (random-uuid)
                       :email email}))
                 (sidekick-user-model/get-by-id! conn {:id test-user-id}))
          app (app-model/get-by-id conn {:id config/sidekick-config-app-id})]
      (cond
        (nil? app)
        (do
          (config-app/create! conn {:id config/sidekick-config-app-id
                                    :creator-id (:id user)})
          (println "Created SidekickDB Config for" (:email user)))

        (not= (:creator_id app) (:id user))
        (do
          (app-model/change-creator!
           conn
           {:id config/sidekick-config-app-id
            :new-creator-id (:id user)})
          (println "Changed SidekickDB Config owner to" (:email user)))

        :else
        (println "SidekickDB Config is owned by" (:email user))))))

(defn bootstrap-for-oss
  "Helper to setup everything the server needs for its initial run."
  [_args]
  (ensure-override-config)
  (println "Migrating database")
  (migrate-database)
  (tracer/init)
  (try
    (disable-self-hosted-bundled-user-logins!)
    (bootstrap-config-app!)
    (finally
      (tracer/shutdown))))
