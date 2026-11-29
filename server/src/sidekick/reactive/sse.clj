(ns sidekick.reactive.sse
  (:require
   [sidekick.config :as config]
   [sidekick.reactive.ephemeral :as eph]
   [sidekick.reactive.session :as session]
   [sidekick.reactive.store :as rs]
   [sidekick.util.exception :as ex]
   [sidekick.util.hazelcast :as h]
   [sidekick.util.tracer :as tracer])
  (:import
   (com.hazelcast.cluster Member)
   (com.hazelcast.core HazelcastInstance IExecutorService)
   (java.util UUID)))

(defn send-messages-to-member [^Member member
                               ^UUID app-id
                               ^UUID session-id
                               ^bytes sse-token-hash
                               messages]
  (let [executor (HazelcastInstance/.getExecutorService (eph/get-hz) "sse-send-message")
        ^Callable callable (h/->SSEMessage app-id session-id sse-token-hash messages)
        sidekick-error (deref (IExecutorService/.submitToMember executor
                                                               callable
                                                               member))]
    (when sidekick-error
      (throw (ex-info (:message sidekick-error)
                      (:ex-data sidekick-error))))))

(defn send-messages-callable* [^UUID app-id
                               ^UUID session-id
                               ^bytes sse-token-hash
                               messages]
  (session/sse-on-messages rs/store {:app-id app-id
                                     :session-id session-id
                                     :sse-token-hash sse-token-hash
                                     :messages messages}))

;; If you change the name of this function or move it to a different
;; namespace, update sidekick.util.hazelcast/send-messages
(defn send-messages-callable [^UUID app-id
                              ^UUID session-id
                              ^bytes sse-token-hash
                              messages]
  (tracer/with-span! {:name "sse/send-messages-callable"
                      :attributes {:app-id app-id
                                   :session-id session-id}}
    (try
      (send-messages-callable* app-id session-id sse-token-hash messages)
      nil
      (catch clojure.lang.ExceptionInfo e
        ;; Reduce the amount of data we send through hz for ordinary errors
        (if-let [sidekick-ex ^Exception (ex/find-sidekick-exception e)]
          {:message (.getMessage sidekick-ex)
           :ex-data (ex-data sidekick-ex)}
          (throw e))))))

(defn get-handle-locally? [^UUID machine-id]
  (and (= machine-id config/machine-id)
       (if (config/dev-only?)
         ;; In dev, send half the requests to ourself through hazelcast
         ;; so we test both paths while developing.
         (= (rand-int 2) 1)
         true)))

(defn enqueue-messages [^UUID machine-id
                        ^UUID app-id
                        ^UUID session-id
                        ^bytes sse-token-hash
                        messages]
  (let [handle-locally? (get-handle-locally? machine-id)]
    (tracer/with-span! {:name "sse/enqueue-messages"
                        :add-exception-handler (fn [span t opts]
                                                 (when-not (contains? #{::ex/member-missing
                                                                        ::ex/session-missing}
                                                                      (-> t
                                                                          (ex/find-sidekick-exception)
                                                                          ex-data
                                                                          ::ex/type))
                                                   (tracer/add-exception! span t opts)))
                        :attributes {:app-id app-id
                                     :machine-id machine-id
                                     :session-id session-id
                                     :handle-locally? handle-locally?
                                     :message-count (count messages)}}
      (if handle-locally?
        ;; Skip hazelcast if the session lives on our machine.
        (send-messages-callable* app-id session-id sse-token-hash messages)
        (let [member (get eph/hz-member-by-machine-id-cache machine-id)]
          (when-not member
            (ex/throw-member-missing! machine-id))
          (send-messages-to-member member app-id session-id sse-token-hash messages))))))
