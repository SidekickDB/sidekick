(ns sidekick.config
  (:require [clojure.string :as string]
            [clojure.tools.logging :as log]
            [sidekick.config-edn :as config-edn]
            [sidekick.util.crypt :as crypt-util]
            [sidekick.util.aws :as aws-util]
            [sidekick.util.email :as email]
            [sidekick.util.env :as env]
            [sidekick.aurora-config :as aurora-config]
            [lambdaisland.uri :as uri]
            [lambdaisland.uri.normalize :as normalize])
  (:import
   (com.google.crypto.tink KeysetHandle)
   (java.net InetAddress)
   (java.time ZoneId ZonedDateTime)
   (javax.crypto.spec SecretKeySpec)))

(defonce hostname
  (delay
    (try
      (.getHostName (InetAddress/getLocalHost))
      (catch Exception e
        (log/error "Error getting hostname" e)
        "unknown"))))

(def ^:dynamic *env*
  nil)

(defn non-blank-env
  "The environment variable's trimmed value, or nil when it is unset or blank.
   Compose files pass unset variables through as empty strings, so empty must
   mean unset."
  [var-name]
  (some-> (env/getenv var-name) string/trim not-empty))

(def staging-env (System/getenv "STAGING"))
(def prod-env (System/getenv "PRODUCTION"))

(defn get-env []
  (cond
    (some? *env*)                                 *env*
    ;; n.b. make sure this the staging check is first so that we can
    ;;      override it in the eb env vars
    (= "true" staging-env)                        :staging
    (= "true" prod-env)                           :prod
    (= "test" (System/getProperty "sidekick.env")) :test
    (= "true" (System/getenv "TEST"))             :test
    :else                                         :dev))

(defn prod? [] (= :prod (get-env)))

(defn dev? [] (= :dev (get-env)))

(defn test? [] (= :test (get-env)))

;; SidekickDB runtime mode. SIDEKICK_RUNTIME_MODE is "self-hosted" or
;; "default". The self-hosting compose files
;; and server/Dockerfile.self-hosted set "self-hosted"; anything else that
;; starts the server, including development and the tests, leaves it unset,
;; which means "default": today's behaviour. get-env is not affected, so a
;; self-hosted server still runs as :dev and none of the :prod or :staging
;; (AWS) paths switch on. See server/test/sidekick/runtime_mode_test.clj.
(def runtime-modes #{"self-hosted" "default"})

(defn runtime-mode-value
  "The configured runtime mode, trimmed and lower-cased, or nil when unset."
  []
  (some-> (env/getenv "SIDEKICK_RUNTIME_MODE") string/trim not-empty string/lower-case))

(defn self-hosted?
  "True in the self-hosted runtime mode."
  []
  (= "self-hosted" (runtime-mode-value)))

(defn dev-only?
  "True for behaviour meant only for developing the server itself: :dev, but
   not a self-hosted server, which also runs as :dev."
  []
  (and (dev?) (not (self-hosted?))))

;; SidekickDB: how long `sidekick.core/stop` spreads the closing of WebSockets
;; over. SIDEKICK_SHUTDOWN_DRAIN_SECONDS sets it in any mode. Unset, a
;; self-hosted server drains for 20 s, and nil leaves upstream's drain (1 s in
;; :dev, 4 minutes otherwise) to the caller.
;; `init` checks the value, so an invalid one stops the server at startup.
(def default-self-hosted-drain-seconds 20)

(def max-shutdown-drain-seconds 3600)

(defn parse-shutdown-drain-seconds
  "The drain in seconds: `value` is a whole number from 0 to 3600; nil or
   blank gives nil."
  [value]
  (when-let [value (some-> value string/trim not-empty)]
    (let [seconds (some-> (re-matches #"\d{1,4}" value) parse-long)]
      (when-not (and seconds (<= seconds max-shutdown-drain-seconds))
        (throw (ex-info (str "SIDEKICK_SHUTDOWN_DRAIN_SECONDS is " (pr-str value)
                             ". Use a whole number of"
                             " seconds from 0 to " max-shutdown-drain-seconds
                             ", or leave it unset.")
                        {:value value})))
      seconds)))

(defn shutdown-drain-opts []
  (when-let [seconds (or (parse-shutdown-drain-seconds
                          (env/getenv "SIDEKICK_SHUTDOWN_DRAIN_SECONDS"))
                         (when (self-hosted?) default-self-hosted-drain-seconds))]
    {:total-ms (* 1000 seconds)
     :max-gap-ms 1000}))

;; SidekickDB: whether temporary apps (POST /dash/apps/ephemeral) are allowed
;; when the config app stores no `ephemeral-apps-enabled` flag; a stored flag
;; always wins. SIDEKICK_TEMPORARY_APPS_ENABLED ("true" or "false") sets it in
;; any mode. Unset, temporary apps are off in the self-hosted mode and on
;; otherwise. `init` checks the value, so an invalid one stops the server at
;; startup.
(defn parse-temporary-apps-enabled
  "true or false for \"true\" or \"false\" in any letter case; nil or blank
   gives nil."
  [value]
  (when-let [v (some-> value string/trim not-empty string/lower-case)]
    (case v
      "true" true
      "false" false
      (throw (ex-info (str "SIDEKICK_TEMPORARY_APPS_ENABLED is " (pr-str value)
                           ". Use \"true\" or \"false\", or leave it unset.")
                      {:value value})))))

(defn temporary-apps-enabled-default []
  (let [v (parse-temporary-apps-enabled
           (env/getenv "SIDEKICK_TEMPORARY_APPS_ENABLED"))]
    (if (some? v)
      v
      (not (self-hosted?)))))

;; SidekickDB: SIDEKICK_TEMPORARY_APPS_RATE_LIMIT (temporary apps per client
;; address per hour) and SIDEKICK_TEMPORARY_APPS_MAX_COUNT (temporary apps at
;; once) set those limits when the config app stores no flag for them; unset,
;; the defaults in sidekick.flags apply. `init` checks both.
(defn parse-temporary-apps-limit
  "A positive whole number from `value` of the variable `var-name`; nil or
   blank gives nil."
  [var-name value]
  (when-let [v (some-> value string/trim not-empty)]
    (let [n (some-> (re-matches #"\d{1,9}" v) parse-long)]
      (when-not (and n (pos? n))
        (throw (ex-info (str var-name " is " (pr-str value)
                             ". Use a whole number above 0, or leave it unset.")
                        {:value value})))
      n)))

(defn temporary-apps-rate-limit []
  (parse-temporary-apps-limit "SIDEKICK_TEMPORARY_APPS_RATE_LIMIT"
                              (env/getenv "SIDEKICK_TEMPORARY_APPS_RATE_LIMIT")))

(defn temporary-apps-max-count []
  (parse-temporary-apps-limit "SIDEKICK_TEMPORARY_APPS_MAX_COUNT"
                              (env/getenv "SIDEKICK_TEMPORARY_APPS_MAX_COUNT")))

(defn runtime-mode-errors
  "Problems with the runtime mode setting, as messages. Empty when it is fine."
  []
  (let [v (runtime-mode-value)]
    (cond
      (and v (not (contains? runtime-modes v)))
      [(str "SIDEKICK_RUNTIME_MODE is \"" v "\". "
            "Use \"self-hosted\" or \"default\", or leave it unset.")]

      (and (= "self-hosted" v) (#{:prod :staging} (get-env)))
      [(str "SIDEKICK_RUNTIME_MODE is \"self-hosted\", "
            "which cannot be combined with PRODUCTION=true or STAGING=true.")]

      :else [])))

(defn exit-on-startup-error?
  "Whether a startup error stops the process. Outside :dev it always does;
   in :dev only when the runtime mode is set to something other than
   \"default\" (a self-hosted server, or an invalid setting)."
  []
  (or (not= :dev (get-env))
      (not (contains? #{nil "default"} (runtime-mode-value)))))

(defn nrepl-enabled?
  "nREPL starts in the default mode, and in the self-hosted mode only when
   SIDEKICK_NREPL is \"true\"."
  []
  (or (not (self-hosted?))
      (= "true" (some-> (env/getenv "SIDEKICK_NREPL") string/trim string/lower-case))))

(defn using-swarm? []
  (some? (System/getenv "SWARM_SERVICE_NAME")))

(defn aws-env? []
  (contains? #{:prod :staging} (get-env)))

(def use-logfmt? (aws-env?))

(def sidekick-config-app-id
  #uuid "24a4d71b-7bb2-4630-9aee-01146af26239")

(defn superuser-email
  "The self-hosted deployment operator's email (SIDEKICK_SUPERUSER_EMAIL),
   normalized. nil when unset (or blank), e.g. on the hosted deployment.
   Throws when set to something that isn't a valid email."
  []
  (when-let [value (some-> (System/getenv "SIDEKICK_SUPERUSER_EMAIL")
                           string/trim
                           not-empty)]
    (or (email/coerce value)
        (throw (ex-info
                "SIDEKICK_SUPERUSER_EMAIL must be a valid email address."
                {:value value})))))

(defonce instance-id
  (delay
    (when (aws-env?)
      (aws-util/get-instance-id))))

(defonce machine-id (random-uuid))

(defonce process-id
  (delay
    (string/replace
     (string/join "_"
                  [(name (get-env))
                   (or @instance-id
                       (crypt-util/random-hex 8))
                   (crypt-util/random-hex 8)])
     #"-" "_")))

(def config-map
  (delay (do
           ;; init-hybrid because we might need it to decrypt the config
           (crypt-util/init-hybrid)
           (crypt-util/register-signature)

           (config-edn/decrypted-config crypt-util/obfuscate
                                        crypt-util/get-hybrid-decrypt-primitive
                                        crypt-util/hybrid-decrypt
                                        (aws-env?)
                                        (config-edn/read-config (get-env))))))

(def rate-limit-hmac-secret
  (delay (SecretKeySpec. (or (some-> @config-map
                                     :rate-limit-hmac-key
                                     crypt-util/secret-value
                                     crypt-util/hex-string->bytes)
                             (crypt-util/random-bytes 32))
                         "HmacSHA256")))

(defn s3-storage-access-key []
  (some-> @config-map :s3-storage-access-key crypt-util/secret-value))

(defn s3-storage-secret-key []
  (some-> @config-map :s3-storage-secret-key crypt-util/secret-value))

;; SidekickDB: blank counts as unset (non-blank-env). The compose files pass
;; these through as empty strings, and an empty S3_ENDPOINT would replace the
;; AWS endpoint with "".
(defn s3-endpoint []
  (or (non-blank-env "S3_ENDPOINT")
      (some-> @config-map :s3-endpoint)))

(defn s3-public-endpoint []
  (or (non-blank-env "S3_PUBLIC_ENDPOINT")
      (some-> @config-map :s3-public-endpoint)
      (s3-endpoint)))

(defn s3-region []
  (or (non-blank-env "AWS_REGION")
      (some-> @config-map :s3-region)
      "us-east-1"))

(defn postmark-token []
  (or (non-blank-env "POSTMARK_TOKEN")
      (some-> @config-map :postmark-token crypt-util/secret-value)))

(defn sendgrid-token []
  (or (non-blank-env "SENDGRID_TOKEN")
      (some-> @config-map :sendgrid-token crypt-util/secret-value)))

(defn resend-token []
  (or (non-blank-env "RESEND_TOKEN")
      (non-blank-env "RESEND_API_KEY")
      (some-> @config-map :resend-token crypt-util/secret-value)))

(defn postmark-account-token []
  (or (non-blank-env "POSTMARK_ACCOUNT_TOKEN")
      (some-> @config-map :postmark-account-token crypt-util/secret-value)))

;; Sender and reply-to addresses have no defaults: we must never send mail as
;; someone else's domain. When a provider is configured but a sender is not,
;; sends that need that sender fail (see sidekick.email-router) and the server
;; warns at boot (see `startup-warnings`).
(defn email-reply-to []
  (non-blank-env "SIDEKICK_EMAIL_REPLY_TO"))

(def email-sender-env-vars
  {:dashboard "SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL"
   :app "SIDEKICK_APP_EMAIL_SENDER_EMAIL"
   :team "SIDEKICK_TEAM_EMAIL_SENDER_EMAIL"})

(defn dashboard-email-sender []
  ;; SidekickDB: the default sender name is SidekickDB (upstream: its product name).
  {:name (or (non-blank-env "SIDEKICK_DASHBOARD_EMAIL_SENDER_NAME")
             "SidekickDB")
   :email (non-blank-env (:dashboard email-sender-env-vars))})

(defn app-email-sender []
  {:name (non-blank-env "SIDEKICK_APP_EMAIL_SENDER_NAME")
   :email (non-blank-env (:app email-sender-env-vars))})

(defn team-email-sender []
  ;; SidekickDB: the default sender name is SidekickDB (upstream: its product name).
  {:name (or (non-blank-env "SIDEKICK_TEAM_EMAIL_SENDER_NAME")
             "SidekickDB")
   :email (non-blank-env (:team email-sender-env-vars))})

(defn email-provider
  "Explicit email-provider override for self-hosted deployments
   (SIDEKICK_EMAIL_PROVIDER = \"postmark\" | \"sendgrid\" | \"resend\"). Wins over token
   auto-detection when set. nil when unset."
  []
  (some-> (System/getenv "SIDEKICK_EMAIL_PROVIDER")
          string/trim
          string/lower-case
          not-empty
          keyword))

(defn resend-send-enabled? []
  (not (string/blank? (resend-token))))

(defn sendgrid-send-enabled? []
  (not (string/blank? (sendgrid-token))))

(defn postmark-send-enabled? []
  (not (string/blank? (postmark-token))))

(defn email-send-enabled?
  "True when any email provider has a token, i.e. mail will really be sent."
  []
  (or (resend-send-enabled?)
      (sendgrid-send-enabled?)
      (postmark-send-enabled?)))

(defn missing-email-sender-env-vars
  "Sender env vars that are unset while an email provider is configured."
  []
  (when (email-send-enabled?)
    (let [senders {:dashboard (dashboard-email-sender)
                   :app (app-email-sender)
                   :team (team-email-sender)}]
      (vec (for [[k env-var] email-sender-env-vars
                 :when (nil? (:email (get senders k)))]
             env-var)))))

(defn postmark-admin-enabled? []
  (not (string/blank? (postmark-account-token))))

(defn secret-discord-token []
  (some-> @config-map :secret-discord-token crypt-util/secret-value))

(defn discord-enabled? []
  (not (string/blank? (secret-discord-token))))

;; SidekickDB: the operator's own Discord channels, not upstream's. No
;; defaults: a message to a channel whose id is unset is not sent.
(def discord-signups-channel-id
  (non-blank-env "SIDEKICK_DISCORD_SIGNUPS_CHANNEL_ID"))

(def discord-teams-channel-id
  (non-blank-env "SIDEKICK_DISCORD_TEAMS_CHANNEL_ID"))

(def discord-debug-channel-id
  (non-blank-env "SIDEKICK_DISCORD_DEBUG_CHANNEL_ID"))

(def discord-errors-channel-id
  (non-blank-env "SIDEKICK_DISCORD_ERRORS_CHANNEL_ID"))

(def sidekick-on-sidekick-app-id
  (when-let [app-id (System/getenv "SIDEKICK_ON_SIDEKICK_APP_ID")]
    (parse-uuid app-id)))

(def webhook-signing-key* (delay (-> @config-map
                                     :webhook-keyset
                                     crypt-util/decode-keyset-handle)))

(defn webhook-signing-key ^KeysetHandle []
  @webhook-signing-key*)

(def webhook-public-key* (delay (-> (webhook-signing-key)
                                    (.getPublicKeysetHandle))))

(defn webhook-public-key ^KeysetHandle []
  @webhook-public-key*)

(defn db-url->config [url]
  (cond (string/starts-with? url "jdbc")
        {:jdbcUrl url}

        (string/starts-with? url "postgresql")
        (let [{:keys [user password host port path]} (uri/parse url)]
          {:dbtype "postgres"
           :dbname (if (string/starts-with? path "/")
                     (subs path 1)
                     path)
           :user user
           :password (normalize/percent-decode password)
           :host host
           :port (when port
                   (Integer/parseInt port))})

        :else
        (throw (Exception. "Invalid database connection string. Expected either a JDBC url or a postgres url."))))

(defn aurora-config-from-database-url []
  (let [url (or (System/getenv "DATABASE_URL")
                (some-> @config-map :database-url crypt-util/secret-value)
                "jdbc:postgresql://localhost:5432/sidekick")]
    (db-url->config url)))

(defn aurora-config-from-cluster-id [application-name]
  (when-let [cluster-id (or (System/getenv "DATABASE_CLUSTER_ID")
                            (some-> @config-map :database-cluster-id))]
    (aurora-config/rds-cluster-id->db-config cluster-id application-name)))

(defn db-application-name []
  (uri/query-encode (format "%s, %s"
                            @hostname
                            @process-id)))

(defn get-aurora-config []
  (let [application-name (db-application-name)
        config (or (aurora-config-from-cluster-id application-name)
                   (aurora-config-from-database-url))]
    (assoc config
           :ApplicationName application-name)))

(defn next-aurora-config-from-cluster-id [application-name]
  (when-let [cluster-id (or (System/getenv "NEXT_DATABASE_CLUSTER_ID")
                            (some-> @config-map :next-database-cluster-id))]
    (aurora-config/rds-cluster-id->db-config cluster-id application-name)))

(defn next-aurora-config-from-database-url []
  (when-let [url (or (System/getenv "NEXT_DATABASE_URL")
                     (some-> @config-map :next-database-url crypt-util/secret-value))]
    (db-url->config url)))

(defn get-next-aurora-config []
  (let [application-name (db-application-name)]
    (when-let [config (or (next-aurora-config-from-cluster-id application-name)
                          (next-aurora-config-from-database-url))]
      (assoc config
             :ApplicationName application-name))))

(defn dashboard-origin
  ([] (dashboard-origin {:env (get-env)}))
  ;; SidekickDB: no default on upstream's hosts for :prod and :staging
  ;; (upstream: its www and staging sites); set SIDEKICK_DASHBOARD_URL.
  ([_opts]
   (or (System/getenv "SIDEKICK_DASHBOARD_URL")
       "http://localhost:3000")))

;; The load-balancer listener's SNS topic and SQS queue prefix have no
;; defaults: we must never subscribe to a topic in someone else's AWS
;; account. When either is unset the listener doesn't start.
(def instance-events-sns-topic-arn
  (non-blank-env "INSTANCE_EVENTS_SNS_TOPIC_ARN"))

(def instance-events-sqs-queue-arn-prefix
  (non-blank-env "INSTANCE_EVENTS_SQS_TOPIC_ARN_PREFIX"))

(defn loadbalancer-listener-configured? []
  (boolean (and instance-events-sns-topic-arn
                instance-events-sqs-queue-arn-prefix)))

;; ---
;; Stripe
;; SidekickDB: billing uses the operator's own Stripe account, set with four
;; environment variables. Upstream read the secret key from a differently
;; named variable or the config file, the webhook secret from the config file,
;; and had the price ids of its own account in this file. Billing is on only when all four are
;; set. With none set the server makes no Stripe call and offers the included
;; plans; with only some set `init` stops the server at startup. The key says
;; whether Stripe runs in test or live mode (sk_test_ / rk_test_ against
;; sk_live_ / rk_live_).
(def stripe-env-vars
  [[:secret-key "SIDEKICK_STRIPE_SECRET_KEY" #"^(sk|rk)_(test|live)_\S+$"
    "a Stripe secret or restricted key (sk_test_..., sk_live_..., rk_test_... or rk_live_...)"]
   [:webhook-secret "SIDEKICK_STRIPE_WEBHOOK_SECRET" #"^whsec_\S+$"
    "the signing secret of the webhook endpoint (whsec_...)"]
   [:pro-price-id "SIDEKICK_STRIPE_PRO_PRICE_ID" #"^price_\S+$"
    "the id of the monthly Pro price, charged per app (price_...)"]
   [:startup-price-id "SIDEKICK_STRIPE_STARTUP_PRICE_ID" #"^price_\S+$"
    "the id of the monthly Startup price, charged per organisation (price_...)"]])

(defn read-stripe-settings
  "The Stripe settings from the environment: nil when none of the four
   variables is set, a map when all are set and well formed. Throws when only
   some are set or one does not look like what it should be. Values are never
   put in the message."
  []
  (let [values (into {} (for [[k var-name] stripe-env-vars]
                          [k (non-blank-env var-name)]))
        missing (for [[k var-name] stripe-env-vars
                      :when (nil? (get values k))]
                  var-name)
        malformed (for [[k var-name pattern expected] stripe-env-vars
                        :let [v (get values k)]
                        :when (and v (not (re-find pattern v)))]
                    (str var-name " must be " expected))]
    (cond
      (every? nil? (vals values))
      nil

      (seq missing)
      (throw (ex-info (str "Stripe billing is only partly configured. Missing: "
                           (string/join ", " missing)
                           ". Set all of "
                           (string/join ", " (map second stripe-env-vars))
                           ", or none of them to leave billing off.")
                      {:missing (vec missing)}))

      (seq malformed)
      (throw (ex-info (str "Stripe billing is misconfigured. "
                           (string/join ". " malformed) ".")
                      {:malformed (vec malformed)}))

      :else
      (assoc values
             :live-mode? (boolean (re-find #"^(sk|rk)_live_" (:secret-key values)))))))

(defonce ^:private stripe-settings* (delay (read-stripe-settings)))

(defn stripe-settings
  "The Stripe settings, read once. nil when billing is off."
  []
  @stripe-settings*)

(defn billing-enabled? []
  (some? (stripe-settings)))

(defn stripe-live-mode? []
  (boolean (:live-mode? (stripe-settings))))

(defn stripe-secret []
  (:secret-key (stripe-settings)))

;; True when billing is off: the server then offers the included plans.
(defn default-paid-app? []
  (not (billing-enabled?)))

(defn stripe-webhook-secret []
  (:webhook-secret (stripe-settings)))

(defn stripe-return-url [type obj-id]
  (case type
    :app (str (dashboard-origin)
              "/dash?t=billing&app="
              obj-id)
    :org (str (dashboard-origin)
              "/dash/org?tab=billing&org="
              obj-id)))

(defn stripe-pro-subscription []
  (:pro-price-id (stripe-settings)))

(defn stripe-startup-subscription []
  (:startup-price-id (stripe-settings)))

(defn get-honeycomb-api-key []
  (some-> @config-map :honeycomb-api-key crypt-util/secret-value))

(defn get-honeycomb-endpoint []
  (or (System/getenv "HONEYCOMB_ENDPOINT")
      "https://api.honeycomb.io:443"))

;; ---
;; PostHog
(defn get-posthog-api-key []
  (some-> @config-map :posthog-api-key crypt-util/secret-value))

(defn posthog-enabled? []
  (not (string/blank? (get-posthog-api-key))))

(defn get-google-oauth-client
  ([]
   (get-google-oauth-client
    (System/getenv "SIDEKICK_DASHBOARD_GOOGLE_OAUTH_CLIENT_ID")
    (System/getenv "SIDEKICK_DASHBOARD_GOOGLE_OAUTH_CLIENT_SECRET")))
  ([client-id client-secret]
   (cond
     (every? string/blank? [client-id client-secret])
     (-> @config-map :google-oauth-client)

     (some string/blank? [client-id client-secret])
     (throw (ex-info (str "SIDEKICK_DASHBOARD_GOOGLE_OAUTH_CLIENT_ID and "
                          "SIDEKICK_DASHBOARD_GOOGLE_OAUTH_CLIENT_SECRET must be set together")
                     {}))

     :else
     {:client-id client-id
      :client-secret (crypt-util/obfuscate client-secret)})))

(defn dashboard-google-oauth-configured?
  "True when dashboard Google sign-in has a client, from the environment or the
   config file."
  []
  (some? (get-google-oauth-client)))

;; DNS-over-HTTPS resolvers for the SSRF-guarded HTTP client (webhooks, OAuth
;; discovery and JWKS). SIDEKICK_DNS_OVER_HTTPS_URLS is a comma-separated list of
;; DoH endpoints, or "system" to use the system resolver only.
(def default-dns-over-https-urls
  ["https://cloudflare-dns.com/dns-query"
   "https://dns.google/dns-query"])

(defn parse-dns-over-https-urls
  "nil or blank means the defaults; \"system\" means no DoH (empty vector).
   Only the literal \"system\" selects the system resolver: a value with no
   endpoints in it, such as \",\", is rejected instead of silently turning
   DoH off."
  [value]
  (let [value (some-> value string/trim not-empty)]
    (cond
      (nil? value) default-dns-over-https-urls
      (= "system" (string/lower-case value)) []
      :else (let [urls (->> (string/split value #",")
                            (map string/trim)
                            (remove string/blank?)
                            vec)]
              (when (empty? urls)
                (throw (ex-info (str "SIDEKICK_DNS_OVER_HTTPS_URLS has no DNS-over-HTTPS URL in it: "
                                     (pr-str value)
                                     ". Use a comma-separated list of URLs, or \"system\".")
                                {:value value})))
              urls))))

(defn dns-over-https-urls []
  (parse-dns-over-https-urls (env/getenv "SIDEKICK_DNS_OVER_HTTPS_URLS")))

(defn shared-oauth-clients []
  (-> @config-map :shared-oauth-clients))

;; Buckets have no defaults outside of tests. S3 bucket names are global, so a
;; default name would point at a bucket in someone else's AWS account.
(def s3-bucket-name
  (or (non-blank-env "S3_BUCKET")
      (when (= :test (get-env))
        "sidekick-test-bucket")))

;; nil means WAL history is stored in postgres.
(def s3-wal-history-bucket-name
  (when-not (= "pg" (System/getenv "WAL_HISTORY_STORAGE"))
    (non-blank-env "WAL_HISTORY_BUCKET_NAME")))

;; nil means app backups are disabled.
(def s3-app-backups-bucket-name
  (or (non-blank-env "S3_APP_BACKUPS_BUCKET")
      (when (= :test (get-env))
        "sidekick-test-app-backups")))

(def app-backups-not-configured-message
  (str "Backups are not configured on this server. Set S3_APP_BACKUPS_BUCKET "
       "to an existing S3 bucket and restart the server."))

(defn app-backups-enabled? []
  (some? s3-app-backups-bucket-name))

(defn startup-warnings
  "Configuration problems that should be logged loudly when the server boots."
  []
  (cond-> []
    (nil? s3-bucket-name)
    (conj "S3_BUCKET is not set. File storage will fail until it is set.")

    (not (app-backups-enabled?))
    (conj "S3_APP_BACKUPS_BUCKET is not set. App backups are disabled.")

    (not (email-send-enabled?))
    (conj (str "No email provider is configured. Emails are not sent; "
               "dashboard login codes are printed to this log."))

    (seq (missing-email-sender-env-vars))
    (conj (str "An email provider is configured, but "
               (string/join ", " (missing-email-sender-env-vars))
               " is not set. Emails from that sender will fail until it is set."))))

(def wal-history-prefix
  (when (= :dev (get-env))
    @hostname))

;; SidekickDB: no CloudFront hosts (upstream: its own distributions for its
;; buckets, also in :dev, which a self-hosted server runs as).
(def cloudfront-s3-url {})

(def cloudfront-signing-key
  (delay (when-let [{:keys [key-id private-key]} (-> @config-map
                                                     :cloudfront-signing-key)]
           {:key-id key-id
            :private-key (-> private-key
                             crypt-util/secret-value
                             crypt-util/cloudfront-key-from-bytes)})))

(defn get-connection-pool-size []
  (or (some-> (System/getenv "CONNECTION_POOL_SIZE")
              (parse-long))
      (case (get-env)
        (:prod :staging) 400
        20)))

(defn env-integer [var-name]
  (when-let [envvar (System/getenv var-name)]
    (Integer/parseInt envvar)))

(defn get-server-port []
  (or (env-integer "PORT")
      (env-integer "BEANSTALK_PORT")
      (if-not (= :test (get-env))
        8888
        8886)))

(defn get-server-ssl-port []
  (or (env-integer "SSL_PORT")
      (if-not (= :test (get-env))
        8889
        8887)))

(def server-origin
  ;; SidekickDB: no default on upstream's API hosts for :prod and :staging;
  ;; set SIDEKICK_BACKEND_URL.
  (or (System/getenv "SIDEKICK_BACKEND_URL")
      (str "http://localhost:" (get-server-port))))

(defn secure-cookies?
  "Whether cookies the server sets are marked Secure. Upstream: outside :dev.
   Self-hosted: when the server is reached over https (SIDEKICK_BACKEND_URL),
   so a plain-http deployment keeps working."
  []
  (if (self-hosted?)
    (string/starts-with? (string/lower-case (str server-origin)) "https:")
    (not= :dev (get-env))))

(defn get-nrepl-port []
  (or (env-integer "NREPL_PORT") 6005))

(defn get-hz-port []
  (if-let [env-port (env-integer "HZ_PORT")]
    ;; In prod, HZ_PORT must be 5701-5708 (AWS default range)
    (if (or (= :dev (get-env))
            (<= 5701 env-port 5708))
      env-port
      (do
        (log/error "Invalid HZ_PORT" env-port)
        5701))
    5701))

(def grpc-port-offset 100)

(defn get-grpc-server-port []
  (+ (get-hz-port) grpc-port-offset))

(defn get-nrepl-bind-address []
  (or (System/getenv "NREPL_BIND_ADDRESS")
      (case (get-env)
        (:prod :staging) "0.0.0.0"
        nil)))

;; Should be increased by 1 every time we move the slot to a new
;; machine. This gives us a way to have a consistent ordering of LSNs
;; across database upgrades.
(def invalidator-slot-num 2)

;; Cuts off when the calendar turns to March in every time zone on Earth
(def free-teams-cutoff (-> (ZonedDateTime/of 2026 3 1 0 0 0 0 (ZoneId/of "Etc/GMT+12"))
                           (.toInstant)))

(defn pg-lock-ns
  "Creates a unique namespace for a pg advisory lock."
  [k]
  (int (case k
         :webhook 1
         :webhook-config 2)))

;; SidekickDB: the default weight limit of each app's datalog query cache
;; (reactive/store.clj). Upstream fixes it at 500 MiB, most of the heap the
;; self-hosted stack gives the server. SIDEKICK_QUERY_CACHE_MAX_BYTES sets it;
;; unset, it is a quarter of the maximum heap, at most upstream's 500 MiB.
(def upstream-query-cache-max-bytes (* 1024 1024 500))

(defn parse-query-cache-max-bytes
  "The limit in bytes. `value` is a positive number of bytes, optionally with a
   k, m or g suffix (powers of 1024); nil or blank means a quarter of
   `max-heap`, at most 500 MiB."
  [value max-heap]
  (if-let [value (some-> value string/trim not-empty)]
    (let [[_ n unit] (re-matches #"(?i)(\d{1,18})([kmg]?)" value)
          bytes (some-> n
                        parse-long
                        (*' (case (string/lower-case unit)
                              "" 1
                              "k" 1024
                              "m" (* 1024 1024)
                              "g" (* 1024 1024 1024))))]
      (when-not (and bytes (pos? bytes) (<= bytes Long/MAX_VALUE))
        (throw (ex-info (str "SIDEKICK_QUERY_CACHE_MAX_BYTES is " (pr-str value)
                             ". Use a positive number of"
                             " bytes, optionally with a k, m or g suffix (512m).")
                        {:value value})))
      (long bytes))
    (min (quot max-heap 4) upstream-query-cache-max-bytes)))

(defn query-cache-max-bytes []
  (parse-query-cache-max-bytes (env/getenv "SIDEKICK_QUERY_CACHE_MAX_BYTES")
                               (Runtime/.maxMemory (Runtime/getRuntime))))

(defn init []
  (when-let [errors (seq (runtime-mode-errors))]
    (throw (ex-info (string/join " " errors) {:runtime-mode (runtime-mode-value)})))
  ;; SidekickDB: fail at startup on an invalid query cache size
  (query-cache-max-bytes)
  ;; SidekickDB: and on an invalid shutdown drain, not only when stopping
  (shutdown-drain-opts)
  ;; SidekickDB: and on an invalid SIDEKICK_TEMPORARY_APPS_* setting
  (temporary-apps-enabled-default)
  (temporary-apps-rate-limit)
  (temporary-apps-max-count)
  ;; SidekickDB: and on a partly set or malformed SIDEKICK_STRIPE_* setting
  (stripe-settings)
  ;; load the config-map so we can fail early if it's not
  ;; valid
  (let [config @config-map]
    (get-google-oauth-client)
    config))

(defonce fewer-vfutures? true)
