(ns sidekick.util.tracer
  "Span lib for integrating with Honeycomb"
  (:gen-class)
  (:require
   [clojure.main :as main]
   [clojure.test :as test]
   [sidekick.flags :as flags]
   [sidekick.config :as config]
   [sidekick.util.id-generator :as id-gen]
   [sidekick.util.logging-exporter :as logging-exporter]
   [steffan-westcott.clj-otel.api.attributes :as attr])
  (:import
   (io.opentelemetry.api.common AttributeKey Attributes)
   (io.opentelemetry.api.trace Span StatusCode)
   (io.opentelemetry.context Context)
   (io.opentelemetry.exporter.otlp.trace OtlpGrpcSpanExporter)
   (io.opentelemetry.sdk OpenTelemetrySdk)
   (io.opentelemetry.sdk.common CompletableResultCode)
   (io.opentelemetry.sdk.resources Resource)
   (io.opentelemetry.sdk.trace SdkTracer SdkTracerProvider SpanLimits)
   (io.opentelemetry.sdk.trace.data SpanData)
   (io.opentelemetry.sdk.trace.export BatchSpanProcessor SimpleSpanProcessor SpanExporter)
   (java.util.concurrent TimeUnit)))

(def ^:dynamic *span* nil)

;; Expects an atom with a boolean value if not nil
;; Used to mute `add-exception!` from the outside when the caller expects errors
(def ^:dynamic *silence-exceptions?* nil)

(defonce tracer-sdk
  (atom nil))
(defonce tracer
  (atom nil))

(defn get-tracer ^SdkTracer []
  (if-let [t @tracer]
    t
    (throw (Exception. "Call to trace before initialization."))))

(def span-limits (.. (SpanLimits/builder)
                     ;; https://docs.honeycomb.io/get-started/best-practices/organizing-data/#limits-for-events
                     (setMaxNumberOfAttributes 1900)
                     (build)))

(defn make-log-only-sdk
  "Creates an opentelemetry sdk that logs to the console for use in tests
  and for Open Source when no Honeycomb API key is available."
  ^OpenTelemetrySdk
  []
  (let [trace-provider-builder (SdkTracerProvider/builder)
        sdk-builder (OpenTelemetrySdk/builder)
        log-processor (.build (doto (BatchSpanProcessor/builder (logging-exporter/create))
                                (.setScheduleDelay 500 TimeUnit/MILLISECONDS)))]
    (.setSpanLimits trace-provider-builder ^SpanLimits span-limits)
    (.setIdGenerator trace-provider-builder (id-gen/id-generator))
    (.addSpanProcessor trace-provider-builder log-processor)
    (-> sdk-builder
        (.setTracerProvider (.build trace-provider-builder))
        (.build))))

(defn error-span? [^SpanData span]
  (= StatusCode/ERROR (.getStatusCode (.getStatus span))))

(defn make-honeycomb-exporter
  "Wraps `exporter` so that it only receives spans with an error status
  when the `honeycomb-error-spans-only?` toggle is on. With the toggle
  off, every span is exported."
  ^SpanExporter
  [^SpanExporter exporter]
  (reify SpanExporter
    (export [_this spans]
      (let [spans (if (flags/honeycomb-error-spans-only?)
                    (filterv error-span? spans)
                    spans)]
        (if (seq spans)
          (.export exporter spans)
          (CompletableResultCode/ofSuccess))))
    (flush [_this]
      (.flush exporter))
    (shutdown [_this]
      (.shutdown exporter))
    (toString [_this] "HoneycombExporter")))

(defn make-honeycomb-sdk
  ^OpenTelemetrySdk
  [honeycomb-api-key]
  (let [trace-provider-builder (SdkTracerProvider/builder)
        sdk-builder (OpenTelemetrySdk/builder)
        log-processor (if (config/aws-env?)
                        (let [builder (BatchSpanProcessor/builder (logging-exporter/create))]
                          (.setScheduleDelay builder 500 TimeUnit/MILLISECONDS)
                          (.build builder))
                        (SimpleSpanProcessor/create (logging-exporter/create)))
        otlp-builder (OtlpGrpcSpanExporter/builder)
        resource (.merge (Resource/getDefault)
                         (Resource/create (Attributes/of (AttributeKey/stringKey "service.name")
                                                         "sidekick-server")))]
    (.setSpanLimits trace-provider-builder ^SpanLimits span-limits)
    (.setIdGenerator trace-provider-builder (id-gen/id-generator))

    (.setResource trace-provider-builder resource)
    (.setCompression otlp-builder "gzip")

    (.setEndpoint otlp-builder (config/get-honeycomb-endpoint))
    (.addHeader otlp-builder "x-honeycomb-team" honeycomb-api-key)

    (.addSpanProcessor trace-provider-builder
                       (.build (BatchSpanProcessor/builder
                                (make-honeycomb-exporter (.build otlp-builder)))))

    (.addSpanProcessor trace-provider-builder log-processor)

    (-> sdk-builder
        (.setTracerProvider (.build trace-provider-builder))
        (.build))))

(defn init []
  (let [sdk (if-let [honeycomb-api-key (config/get-honeycomb-api-key)]
              (make-honeycomb-sdk honeycomb-api-key)
              (make-log-only-sdk))]
    (reset! tracer-sdk sdk)
    (reset! tracer (.getTracer sdk "sidekick-server"))))

(defn shutdown []
  (when-let [^OpenTelemetrySdk sdk @tracer-sdk]
    (.close sdk)))

(defn new-span!
  [{span-name :name :keys [attributes source] :as params}]
  (when-not span-name
    (throw (Exception. (format "Expected a map with :name key, got %s." params))))
  (let [thread (Thread/currentThread)
        {:keys [code-ns code-line code-file]} source
        default-attributes (cond-> {"host.name" @config/hostname
                                    "process-id" @config/process-id
                                    "machine-id" config/machine-id
                                    "instance-id" @config/instance-id
                                    "fewer-vfutures" (not (flags/use-more-vfutures?))}
                             thread (assoc "thread.name"
                                           (.getName thread)
                                           "thread.id"
                                           (.getId thread))
                             code-ns     (assoc "code.namespace" code-ns)
                             code-line   (assoc "code.lineno" code-line)
                             code-file   (assoc "code.filepath" code-file))
        attributes'  (merge default-attributes attributes)]
    (-> (get-tracer)
        (.spanBuilder (name span-name))
        (cond->
            *span* (.setParent (-> (Context/current)
                                   (.with *span*)))
            :always (.setAllAttributes (attr/->attributes attributes'))
            (not *span*) .setNoParent)
        .startSpan)))

(def ^:private keyword->StatusCode
  {:unset StatusCode/UNSET
   :ok    StatusCode/OK
   :error StatusCode/ERROR})

(defn- add-exception-data!
  [^Span span
   {:keys [exception escaping? attributes]
    :or   {attributes {}}}]
  (when (and (not logging-exporter/log-spans?)
             (nil? test/*report-counters*)
             (logging-exporter/exception-belongs-to-span? exception (-> span .getSpanContext .getSpanId)))
    (println exception))
  (let [attrs (cond-> attributes
                escaping? (assoc "exception.escaped" (boolean escaping?)))]
    (.recordException span exception (attr/->attributes attrs))))

(defn add-data!
  ([opts]
   (when *span*
     (add-data! *span* opts)))
  ([^Span span {:keys [attributes status exception-data]}]
   (cond-> span
     status
     (.setStatus (keyword->StatusCode (:code status)) (:description status))

     attributes
     (.setAllAttributes (attr/->attributes attributes))

     exception-data
     (add-exception-data! exception-data))))

(defn add-exception!
  ([exception opts]
   (when *span*
     (add-exception! *span* exception opts)))
  ([^Span span exception {:keys [escaping?]}]
   (logging-exporter/add-span-tracker-to-exception span exception)
   (let [triage (main/ex-triage (Throwable->map exception))
         attrs  (into triage (ex-data exception))
         status {:code        :error
                 :description (main/ex-str triage)}]
     (if (and *silence-exceptions?*
              @*silence-exceptions?*)
       (add-data! span {:attributes
                        {:silenced-exception (main/ex-str triage)}})
       (add-data! span {:status status
                        :exception-data {:exception  exception
                                         :escaping?  escaping?
                                         :attributes attrs}})))))

(defn end-span!
  [^Span span]
  (.end span))

(defmacro with-exceptions-silencer
  "Binds `silencer-param` to a function that accepts true or false. If last
   called with `true`, any calls to `add-exception!` in the current thread
   will be ignored."
  [[silencer-param] & body]
  `(let [silencer# (atom false)
         ~silencer-param (fn [value#]
                           (reset! silencer# value#))]
     (binding [*silence-exceptions?* silencer#]
       ~@body)))

(defmacro with-span!
  [span-opts & body]
  `(let [source# {:code-line ~(:line (meta &form))
                  :code-file ~*file*
                  :code-ns   ~(str *ns*)}
         span-opts# (assoc ~span-opts :source source#)
         add-exception-handler# (:add-exception-handler span-opts#)]
     (binding [*span* (new-span! span-opts#)]
       (try
         (do ~@body)
         (catch Throwable t#
           (if add-exception-handler#
             (add-exception-handler# *span* t# {:escaping? true})
             (add-exception! *span* t# {:escaping? true}))
           (throw t#))
         (finally
           (end-span! *span*))))))

(defmacro with-new-trace-root
  "Creates a new root span, divorced from any parent spans."
  [& body]
  `(binding [*span* nil]
     ~@body))

(defn record-info!
  "Analogous to log/info.

  Sometimes you want to just log some information, but there is no parent span.

  For example, if you have a long-running process, it wouldn't make sense to have a
  parent span that encompasses the entire process.

  This function creates a one-off span for you, which you can use to send information
  to Honeycomb."
  [opts]
  (with-span! opts))

(defn record-exception-span! [exception {:keys [name
                                                escaping?
                                                attributes]}]
  (with-span! {:name name
               :attributes attributes}
    (add-exception! exception {:escaping? escaping?})))

;; SidekickDB: upstream's span-uri, honeycomb-uri and athena-query (links for
;; its debug page and its own Honeycomb team and Athena tables) are removed.

(defn current-trace-id []
  (when-let [^Span span *span*]
    (-> span
        (.getSpanContext)
        (.getTraceId))))

(defn current-span-ids []
  (when-let [^Span span *span*]
    {:span-id (-> span
                  (.getSpanContext)
                  (.getSpanId))
     :trace-id (-> span
                   (.getSpanContext)
                   (.getTraceId))}))

