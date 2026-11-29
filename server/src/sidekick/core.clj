(ns sidekick.core
  (:gen-class)
  (:require
   [tool]
   clojure.string
   [clojure.java.io :as io]
   [clojure.tools.logging :as log]
   [compojure.core :refer [defroutes GET POST routes wrap-routes]]
   [sidekick.admin.routes :as admin-routes]
   [sidekick.admin.transact-queue :as admin-tx-queue]
   [sidekick.app-proxy :as app-proxy]
   [sidekick.auth.jwt :as jwt]
   [sidekick.auth.oauth :as oauth]
   [sidekick.config :as config]
   [sidekick.dash.ephemeral-app :as ephemeral-app]
   [sidekick.dash.routes :as dash-routes]
   [sidekick.db.app-backup-jobs :as app-backup-jobs]
   [sidekick.db.indexing-jobs :as indexing-jobs]
   [sidekick.db.hint-testing :as hint-testing]
   [sidekick.db.model.wal-log :as wal-log-model]
   [sidekick.db.model.transaction :as tx-model]
   [sidekick.demo-routes :as demo-routes]
   [sidekick.storage.sweeper :as storage-sweeper]
   [sidekick.flags :as flags]
   [sidekick.flags-impl :as flags-impl]
   [sidekick.gauges :as gauges]
   [sidekick.grpc-server :as grpc-server]
   [sidekick.health :as health]
   [sidekick.honeycomb-api :as honeycomb-api]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.stored-isn-check :as stored-isn-check]
   [sidekick.jdbc.wal :as wal]
   [sidekick.jvm-metrics :as jvm-metrics]
   [sidekick.lib.ring.compression :as compression]
   [sidekick.lib.ring.undertow :as undertow-adapter]
   [sidekick.loadbalancer :as loadbalancer-listener]
   [sidekick.log-config :as log-config]
   [sidekick.mma-example :as mma-example]
   [sidekick.machine-summaries]
   [sidekick.model.history :as history-model]
   [sidekick.model.triples-size-updates :as triples-size-updates]
   [sidekick.nippy]
   [sidekick.nrepl :as nrepl]
   [sidekick.oauth-apps.routes :as oauth-app-routes]
   ;; SidekickDB: temporary, see old_env_names.clj.
   [sidekick.old-env-names :as old-env-names]
   [sidekick.rate-limit :as rate-limit]
   [sidekick.reactive.aggregator :as agg]
   [sidekick.reactive.ephemeral :as eph]
   [sidekick.reactive.invalidator :as inv]
   [sidekick.reactive.session :as session]
   [sidekick.reactive.store :as rs]
   [sidekick.runtime.routes :as runtime-routes]
   [sidekick.backup :as backup]
   [sidekick.scripts.analytics :as analytics]
   [sidekick.scripts.daily-metrics :as daily-metrics]
   [sidekick.scripts.welcome-email :as welcome-email]
   [sidekick.join-room-logger :as join-room-logger]
   [sidekick.storage.routes :as storage-routes]
   [sidekick.stripe :as stripe]
   [sidekick.stripe-webhook :as stripe-webhook]
   [sidekick.superadmin.routes :as superadmin-routes]
   [sidekick.system-catalog-migration :refer [ensure-attrs-on-system-catalog-app]]
   [sidekick.util.async :as ua]
   [sidekick.util.crypt :as crypt-util]
   [sidekick.util.delay :as delay]
   [sidekick.util.http :as http-util]
   [sidekick.util.lang :as lang]
   [sidekick.util.posthog :as posthog]
   [sidekick.util.tracer :as tracer]
   [sidekick.hard-deletion-sweeper :as hard-deletion-sweeper]
   [sidekick.custodian :as custodian]
   [sidekick.webhook-routes :as webhook-routes]
   [sidekick.webhook-processor :as webhook-processor]
   [ring.middleware.cookies :refer [CookieDateTime]]
   [ring.middleware.cors :refer [wrap-cors preflight?]]
   [ring.middleware.json :refer [wrap-json-body wrap-json-response]]
   [ring.middleware.keyword-params :refer [wrap-keyword-params]]
   [ring.middleware.multipart-params :refer [wrap-multipart-params]]
   [ring.middleware.params :refer [wrap-params]]
   [ring.util.http-response :as response])
  (:import
   (clojure.lang IFn)
   (io.undertow Undertow UndertowOptions Undertow$Builder Undertow$ListenerInfo)
   (sidekick.lib.ring.undertow Server)
   (java.text SimpleDateFormat)
   (java.util Locale TimeZone)))

;; --------
;; Middleware

(defn wrap-json-body-except [handler method-paths]
  (fn [request]
    (if (some (fn [[method pattern]]
                (and (= method (:request-method request))
                     (re-matches pattern (:uri request))))
              method-paths)
      (handler request)
      ((wrap-json-body handler {:keywords? true}) request))))

;; --------
;; Wrappers

;; SidekickDB: names SidekickDB (upstream: its product name).
(defn get-index [& _args]
  "<code>Welcome to SidekickDB's Backend!</code>")

(defroutes home-routes
  (GET "/" [] get-index))

;; Makes java.util.Date play nicely with ring's cookie middleware
(let [rfc822Formatter (SimpleDateFormat. "EEE, dd MMM yyyy HH:mm:ss Z" Locale/US)]
  (.setTimeZone rfc822Formatter (TimeZone/getTimeZone "GMT"))
  (extend java.util.Date
    CookieDateTime
    {:rfc822-format
     (fn [date]
       (.format rfc822Formatter date))}))

(defroutes stripe-webhook-routes
  (POST "/hooks/stripe" [] stripe-webhook/webhook))

(defroutes generic-webhook-routes
  (POST "/hooks/honeycomb/exceptions" [] honeycomb-api/webhook))

(defn req-origin [req]
  (get-in req [:headers "origin"]))

(defn allow-cors-origin? [req]
  (case (:uri req)
    ("/platform/oauth/start"
     "/platform/oauth/grant") false
    "/platform/oauth/claim" (= (req-origin req)
                               (config/dashboard-origin))

    true))

(defn wrap-options-cache-control [handler]
  (fn [request]
    (let [response (handler request)]
      (if (or (not (preflight? request))
              (not (allow-cors-origin? request))
              (flags/toggled? :disable-preflight-caching))
        response
        ;; If we allowed the CORs origin, add cache control headers
        (let [max-age (or (str (flags/flag :cors-max-age))
                          "600")]
          (update response :headers merge {"Vary" "origin, Access-Control-Request-Headers"
                                           "Access-Control-Max-Age" max-age
                                           "Cache-Control" (str "public, max-age=" max-age)}))))))

(defn add-security-headers [resp]
  (let [script-shas (some->> resp
                             :inline-scripts
                             (map (comp crypt-util/bytes->b64-string
                                        crypt-util/str->sha256))
                             (map (fn [s] (str "'sha256-" s "'"))))
        default-headers { ;; Don't let anyone put us in an iframe
                         "X-Frame-Options" "DENY"
                         ;; Don't leak path info in referrer
                         "Referrer-Policy" "strict-origin"
                         ;; Tight CSP: default deny. SidekickDB clients talking *to*
                         ;; this API are not governed by this response CSP.
                         "Content-Security-Policy" (str "default-src 'none'; "
                                                        "script-src 'self'"
                                                        (when script-shas
                                                          (str " "
                                                               (clojure.string/join " " script-shas)))
                                                        ;; SidekickDB: the OAuth landing and error
                                                        ;; pages style themselves with inline
                                                        ;; <style> blocks, which default-src 'none'
                                                        ;; would otherwise block.
                                                        "; style-src 'unsafe-inline'"
                                                        "; object-src 'none'; "
                                                        "base-uri 'self'; "
                                                        "frame-ancestors 'none'")
                         ;; Disallow features we don't use
                         "Permissions-Policy" "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()"
                         ;; Only use the content-type we provide, don't let the
                         ;; browser infer it
                         "X-Content-Type-Options" "nosniff"}
        headers (apply dissoc default-headers (flags/flag :filter-security-headers []))]
    ;; SidekickDB: leave a nil response (no route matched) nil, so the outer
    ;; `routes` in `handler` falls through to `not-found`. A headers-only map
    ;; has no :status and Undertow sends it as an empty 200.
    (some-> resp (update :headers merge headers))))

(defn wrap-security-headers [handler]
  (fn [request]
    (let [response (handler request)]
      (add-security-headers response))))

(defn wrap-dev-server-info
  "Adds the responding server's identity in development. This is useful when
   running multiple local servers or verifying that a proxy reached its target."
  [handler]
  (if-not (config/dev-only?)
    handler
    (fn [request]
      ;; SidekickDB: `some->` keeps an unmatched route nil, as in
      ;; `add-security-headers`.
      (some-> (handler request)
              (update :headers merge
                      {"X-Sidekick-Server-Hostname" @config/hostname
                       "X-Sidekick-Server-Port" (str (config/get-server-port))
                       "Access-Control-Expose-Headers" "X-Sidekick-Server-Hostname, X-Sidekick-Server-Port"})))))

(defn not-found [_req]
  (response/not-found {:message "Oops! We couldn't match this route."}))

(defn handler []
  (routes (-> stripe-webhook-routes
              (wrap-routes http-util/tracer-record-route)
              (wrap-routes http-util/wrap-errors)
              (wrap-routes wrap-json-response)
              (wrap-routes http-util/tracer-wrap-span))
          (-> (routes home-routes
                      dash-routes/routes
                      runtime-routes/routes
                      admin-routes/routes
                      superadmin-routes/routes
                      storage-routes/routes
                      generic-webhook-routes
                      stripe-webhook-routes
                      health/routes
                      oauth-app-routes/routes
                      demo-routes/routes
                      mma-example/routes
                      webhook-routes/routes)
              (wrap-routes http-util/tracer-record-route)
              http-util/tracer-record-attrs
              app-proxy/wrap-proxied-app-guard
              wrap-keyword-params
              wrap-params
              wrap-multipart-params
              (wrap-json-body-except #{[:put #"/dash/apps/.*/storage/upload"]
                                       [:put #"/storage/upload"]
                                       [:put #"/admin/storage/upload"]
                                       [:post #"/dash/restores/zip"]})

              http-util/wrap-errors

              wrap-json-response
              (wrap-cors :access-control-allow-origin allow-cors-origin?
                         :access-control-allow-methods [:get :put :post :delete])
              wrap-options-cache-control
              wrap-dev-server-info
              wrap-security-headers
              (http-util/tracer-wrap-span))
          ;; SidekickDB: the 404 carries the same security headers.
          (wrap-security-headers (wrap-json-response not-found))))

(defonce ^Server server
  nil)

(defonce stop-gauge
  nil)

(defn listener-stats [^Server server]
  (let [^Undertow$ListenerInfo listener (some-> server
                                                (.getListenerInfo)
                                                first)]

    (when-let [stats (some-> listener
                             (.getConnectorStatistics))]
      [{:path "sidekick.server.active-connections"
        :value (.getActiveConnections stats)}
       {:path "sidekick.server.active-requests"
        :value (.getActiveRequests stats)}
       {:path "sidekick.server.max-active-connections"
        :value (.getMaxActiveConnections stats)}
       {:path "sidekick.server.max-active-requests"
        :value (.getMaxActiveRequests stats)}
       {:path "sidekick.server.request-count"
        :value (.getRequestCount stats)}
       {:path "sidekick.server.bytes-sent"
        :value (.getBytesSent stats)}
       {:path "sidekick.server.bytes-received"
        :value (.getBytesReceived stats)}
       {:path "sidekick.server.error-count"
        :value (.getErrorCount stats)}])))

(defn worker-stats [^Server server]
  (let [^Undertow undertow (.-server ^Server server)
        worker (.getWorker undertow)
        mx (.getMXBean worker)]
    [{:path "sidekick.server.current-worker-thread-count"
      :value (.getWorkerPoolSize mx)}
     {:path "sidekick.server.max-worker-thread-count"
      :value (.getMaxWorkerPoolSize mx)}
     {:path "sidekick.server.busy-worker-thread-count"
      :value (.getBusyWorkerThreadCount mx)}
     {:path "sidekick.server.worker-queue-size"
      :value (.getWorkerQueueSize mx)}]))

(defn server-stats [^Server server]
  (concat (listener-stats server)
          (worker-stats server)))

(defn start []
  (let [config (merge
                {:host "0.0.0.0"
                 :port (config/get-server-port)
                 :max-entity-size -1
                 :io-threads (* 2 (delay/cpu-count))
                 ;; 8 per io-thread
                 :worker-threads (* 16 (delay/cpu-count))
                 :graceful-shutdown? true
                 :handler-proxy (fn [handler]
                                  (compression/wrap-handler
                                   (app-proxy/handler-proxy handler)
                                   #(flags/toggled? :admin-query-compression? false)))
                 :configurator (fn [^Undertow$Builder builder]
                                 (.setServerOption builder UndertowOptions/ENABLE_STATISTICS true))}
                (when (.exists (io/file "dev-resources/certs/dev.jks"))
                  {:ssl-port (config/get-server-ssl-port)
                   :keystore "dev-resources/certs/dev.jks"
                   :key-password "changeit"}))
        _ (tracer/record-info! {:name "server/start"
                                :attributes (select-keys config [:port :ssl-port])})
        s (undertow-adapter/run-undertow
           (handler)
           config)]

    (lang/set-var! server s)
    (lang/set-var! stop-gauge
      (gauges/add-gauge-metrics-fn
       (fn [_]
         (server-stats s))))))

(defn stop []
  (when (and (bound? #'server)
             server)
    (Server/.shutdownGracefully server))

  ;; SidekickDB: config/shutdown-drain-opts is set in the self-hosted mode or
  ;; by SIDEKICK_SHUTDOWN_DRAIN_SECONDS; otherwise upstream's drain applies.
  (let [drain-opts (or (config/shutdown-drain-opts)
                       {:total-ms (if (config/dev?)
                                    1000
                                    (* 1000 60 4))
                        :max-gap-ms (if (config/dev?)
                                      100
                                      1000)})
        ;; Proxied WebSockets never enter the session store, so they need
        ;; their own drain. Run it alongside the local one so both finish
        ;; within the drain window.
        proxied-drain (future (app-proxy/drain-proxied-connections! drain-opts))]
    (rs/close-connections rs/store drain-opts)
    @proxied-drain)
  (when (and (bound? #'server)
             server)
    ;; Wait another 20 seconds for the server to shut down
    (Server/.awaitShutdown server (* 1000 20)))
  ;; Stop the server
  (lang/clear-var! server Server/.stop)
  (lang/clear-var! stop-gauge IFn/.invoke))

(defn restart []
  (stop)
  (start))

(defn shutdown-hook []
  (jvm-metrics/stop)
  (tracer/record-info! {:name "shut-down.start"})
  (tracer/with-span! {:name "shut-down"}
    (tracer/with-span! {:name "stop-server"}
      (stop))
    @(ua/all-of
      (future
        (tracer/with-span! {:name "stop-aggregator"}
          (agg/stop-global)))
      (future
        (tracer/with-span! {:name "stop-ephemeral"}
          (eph/stop))
        (tracer/with-span! {:name "stop-invalidator"}
          (inv/stop-global))
        (tracer/with-span! {:name "stop-grpc"}
          (grpc-server/stop-global))
        (tracer/with-span! {:name "stop-webhook-processor"}
          (webhook-processor/stop-global)))
      (future
        (tracer/with-span! {:name "stop-indexing-jobs"}
          (indexing-jobs/stop)))
      (future
        (tracer/with-span! {:name "stop-app-backup-jobs"}
          (app-backup-jobs/stop)))
      (future
        (tracer/with-span! {:name "stop-join-room-logger"}
          (join-room-logger/stop)))
      (future
        (tracer/with-span! {:name "stop-hard-deletion-sweeper"}
          (hard-deletion-sweeper/stop)))
      (future
        (tracer/with-span! {:name "stop-custodian"}
          (custodian/stop)))
      (future
        (when (posthog/enabled?)
          (tracer/with-span! {:name "stop-posthog"}
            (posthog/flush!)
            (posthog/shutdown!))))
      (future
        (tracer/with-span! {:name "stop-rate-limit-sweeper"}
          (rate-limit/stop)))
      (future
        (tracer/with-span! {:name "stop-wal-log-truncator"}
          (wal-log-model/stop)))
      (future
        (tracer/with-span! {:name "stop-history-truncator"}
          (history-model/stop)))
      (future
        (tracer/with-span! {:name "stop-loadbalancer-listener"}
          (loadbalancer-listener/stop)))
      (future
        (tracer/with-span! {:name "stop-app-proxy"}
          (app-proxy/stop)))
      (future
        (tracer/with-span! {:name "stop-triples-size-updates"}
          (triples-size-updates/stop-global)))
      (future
        (tracer/with-span! {:name "stop-backup"}
          (backup/stop)))))
  (tracer/shutdown))

(defn add-shutdown-hook []
  (.addShutdownHook
   (Runtime/getRuntime)
   (Thread.
    (fn []
      (@(resolve 'sidekick.core/shutdown-hook))))))

(def self-hosted-skipped-init-steps
  "Startup steps that the self-hosted runtime mode skips: upstream's hosted
   operations and analytics. See runtime_mode_test.clj, which also fails on a
   step it does not know, so each new upstream step gets a decision."
  #{:app-proxy :join-room-logger :hint-testing})

(defn skip-init-step? [operation]
  (or (and (config/self-hosted?)
           (contains? self-hosted-skipped-init-steps operation))
      (and (= :nrepl operation)
           (not (config/nrepl-enabled?)))))

(defmacro with-log-init [operation & body]
  `(if (skip-init-step? ~operation)
     (tracer/record-info! {:name (format "init.skip.%s" (name ~operation))})
     (do
       (tracer/record-info! {:name (format "init.start.%s" (name ~operation))})
       (tracer/with-span! {:name (format "init.finish.%s" (name ~operation))}
         ;; Don't let ourselves be the parent of any child spans
         (tracer/with-new-trace-root
           ~@body)))))

(defn -main [& _args]
  (try
    (binding [*print-namespace-maps* false]
      (log-config/init)
      (log/info "Initializing...")
      ;; SidekickDB: before config/init, so the names are logged also when a
      ;; missed rename stops the startup. Temporary, see old_env_names.clj.
      (old-env-names/warn!)
      (let [{:keys [aead-keyset]} (config/init)]
        (crypt-util/init aead-keyset))
      (doseq [warning (config/startup-warnings)]
        (log/warn warning))

      (tracer/init)

      (when (config/posthog-enabled?)
        (with-log-init :posthog
          (posthog/init! {:api-key (config/get-posthog-api-key)})))

      (with-log-init :uncaught-exception-handler
        (Thread/setDefaultUncaughtExceptionHandler
         (ua/logging-uncaught-exception-handler)))

      (with-log-init :shutdown-hook
        (add-shutdown-hook))

      (with-log-init :gauges
        (gauges/start))
      (with-log-init :jvm-metrics
        (jvm-metrics/start))
      (with-log-init :nrepl
        (nrepl/start))
      (with-log-init :oauth
        (oauth/start))
      (with-log-init :jwt
        (jwt/start))
      (with-log-init :aurora
        (aurora/start))
      ;; SidekickDB: refuse to start on a restored database whose stored ISNs
      ;; are above its WAL position, before anything writes new ISNs. See
      ;; UPSTREAM.md, "SidekickDB's own fixes".
      (with-log-init :stored-isn-check
        (stored-isn-check/check! (aurora/conn-pool :read)))
      (with-log-init :tx-model
        (tx-model/init (aurora/conn-pool :read)))
      (with-log-init :system-catalog
        (ensure-attrs-on-system-catalog-app))
      (with-log-init :reactive-store
        (rs/start))
      (with-log-init :grpc-server
        (grpc-server/start-global))
      (with-log-init :ephemeral
        (eph/start))
      (with-log-init :stripe
        (stripe/init))
      (with-log-init :session
        (session/start rs/store))
      (with-log-init :webhook-processor
        (webhook-processor/start-global))
      (with-log-init :invalidator
        (inv/start-global))
      (with-log-init :wal
        (wal/start))

      (with-log-init :flags
        (flags-impl/init config/sidekick-config-app-id
                         flags/queries
                         flags/query-results))

      (with-log-init :app-proxy
        (app-proxy/start))

      (with-log-init :aggregator
        (agg/start-global))
      (with-log-init :ephemeral-app
        (ephemeral-app/start))
      ;; SidekickDB: the session-counter step is removed, see UPSTREAM.md.
      (with-log-init :join-room-logger
        (join-room-logger/start))
      (with-log-init :indexing-jobs
        (indexing-jobs/start))
      (with-log-init :app-backup-jobs
        (app-backup-jobs/start))
      (with-log-init :storage-sweeper
        (storage-sweeper/start))
      (with-log-init :hard-deletion-sweeper
        (hard-deletion-sweeper/start))
      (with-log-init :custodian
        (custodian/start))
      (with-log-init :rate-limit-sweeper
        (rate-limit/start))
      (with-log-init :wal-log-truncator
        (wal-log-model/start))
      (with-log-init :history-truncator
        (history-model/start))
      (when (= (config/get-env) :prod)
        (with-log-init :analytics
          (analytics/start)))
      (when (= (config/get-env) :prod)
        (with-log-init :daily-metrics
          (daily-metrics/start)))
      (when (= (config/get-env) :prod)
        (with-log-init :welcome-email
          (welcome-email/start)))
      (when (and (= (config/get-env) :prod)
                 (config/aws-env?)
                 (config/app-backups-enabled?))
        (with-log-init :backup
          (backup/start)))

      (with-log-init :hint-testing
        (hint-testing/start))
      (with-log-init :admin-tx-queue
        (admin-tx-queue/start))
      (with-log-init :web-server
        (start))
      (try
        (when (and @config/instance-id
                   (config/loadbalancer-listener-configured?))
          (with-log-init :loadbalancer-listener
            (loadbalancer-listener/start)))
        (catch Throwable t
          (tracer/record-exception-span! t {:name "load-balancer-listener-init-error"
                                            :escaping? false})))
      (with-log-init :triples-size-updates
        (triples-size-updates/start-global))
      (log/info "Finished initializing"))
    (catch Throwable t
      (log/error t "Error in startup")
      (when (and (not= (System/getenv "EXIT_ON_ERROR") "false")
                 (config/exit-on-startup-error?))
        (log/info "Exiting")
        (System/exit 1)))))

(defn before-ns-unload []
  (stop))

(defn after-ns-reload []
  (start))
