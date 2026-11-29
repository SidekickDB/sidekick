(ns sidekick.webhook-sender-test
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is]]
   [sidekick.smokescreen :as smokescreen]
   [sidekick.util.crypt :as crypt-util]
   [sidekick.webhook-routes :as webhook-routes]
   [sidekick.webhook-sender :as webhook-sender])
  (:import
   (java.math BigInteger)
   (java.net InetAddress UnknownHostException)
   (java.nio.charset StandardCharsets)
   (java.security KeyFactory PublicKey Signature)
   (java.security.spec EdECPoint EdECPublicKeySpec NamedParameterSpec)
   (java.util Base64)
   (java.util.concurrent ExecutionException)
   (mockwebserver3 MockResponse$Builder MockWebServer)
   (okio Buffer)))

(defn jwk->public-key ^PublicKey [{:keys [x]}]
  (let [key-bytes (.decode (Base64/getUrlDecoder) ^String x)
        x-odd? (not (zero? (bit-and (aget key-bytes 31) 0x80)))
        y-bytes (byte-array key-bytes)
        _ (aset y-bytes 31 (byte (bit-and (aget y-bytes 31) 0x7F)))
        be-bytes (byte-array (reverse y-bytes))
        y (BigInteger. 1 be-bytes)
        spec (EdECPublicKeySpec. NamedParameterSpec/ED25519
                                 (EdECPoint. x-odd? y))]
    (.generatePublic (KeyFactory/getInstance "Ed25519") spec)))

(deftest sign-webhook-signature-verifies
  (let [body "{\"event\":\"create\"}"
        body-bytes (.getBytes body StandardCharsets/UTF_8)
        {:keys [kid signature t]} (webhook-sender/sign-webhook body-bytes)
        jwk (->> (webhook-routes/get-signing-keys nil)
                 :body
                 :keys
                 (filter #(= kid (:kid %)))
                 first)
        pub-key (jwk->public-key jwk)
        sig-bytes (crypt-util/hex-string->bytes signature)
        verifier (doto (Signature/getInstance "Ed25519")
                   (.initVerify pub-key)
                   (.update (.getBytes (str t "." body)
                                       StandardCharsets/UTF_8)))

        verifies? (.verify verifier sig-bytes)]
    (is verifies?)))

;; Tests against nip.io, which will return the IP we put before the hostname
(deftest dns-resolver-filters-bad-ips
  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://127.0.0.1.nip.io"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?])))

  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://10.0.0.1.nip.io"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?])))

  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://169.254.169.254.nip.io"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?])))

  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://127.0.0.1"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?])))

  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://10.0.0.1"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?])))

  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://169.254.169.254"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?])))

  (is (= {:success? false
          :error-type "dns"
          :error-message "Could not resolve hostname."}
         (select-keys (webhook-sender/send-webhook "https://[::1]"
                                                   (random-uuid)
                                                   0
                                                   (.getBytes "{\"hello\": \"world\"}" "UTF-8"))
                      [:error-type :error-message :success?]))))

(deftest send-webhook-delivers-valid-signature
  ;; Bypass smokescreen so we can route to a local MockWebServer via 127.0.0.1.nip.io.
  ;; The DoH resolver still does a real lookup against the nip.io wildcard.
  (with-redefs [smokescreen/bad-ip? (constantly false)]
    (let [server (doto (MockWebServer.) (.start))]
      (try
        (.enqueue server (.build (MockResponse$Builder.)))
        (let [body "{\"event\":\"create\"}"
              body-bytes (.getBytes body StandardCharsets/UTF_8)
              url (str "http://127.0.0.1.nip.io:" (.getPort server) "/hook")
              _ (webhook-sender/send-webhook url (random-uuid) 0 body-bytes)
              recorded (.takeRequest server)
              sig-header (.. recorded (getHeaders) (get "Sidekick-Signature"))
              {:strs [t kid v1]} (into {} (for [pair (string/split sig-header #",")
                                                :let [[k v] (string/split pair #"=" 2)]]
                                            [k v]))
              jwk (->> (webhook-routes/get-signing-keys nil)
                       :body
                       :keys
                       (filter #(= kid (:kid %)))
                       first)
              pub-key (jwk->public-key jwk)
              sig-bytes (crypt-util/hex-string->bytes v1)
              recorded-body (.. recorded (getBody) (utf8))
              verifies? (fn [message]
                          (.verify (doto (Signature/getInstance "Ed25519")
                                     (.initVerify pub-key)
                                     (.update (.getBytes ^String message
                                                         StandardCharsets/UTF_8)))
                                   sig-bytes))]
          (is (= body recorded-body))
          (is (= "SidekickDB Webhook Sender"
                 (.. recorded (getHeaders) (get "User-Agent"))))
          ;; SidekickDB: the signature goes only in Sidekick-Signature.
          (is (nil? (.. recorded (getHeaders) (get (str "Inst" "ant-Signature")))))
          (is (verifies? (str t "." recorded-body)))
          (is (not (verifies? (str t "." recorded-body " "))))
          (is (not (verifies? (str (inc (parse-long t)) "." recorded-body)))))
        (finally
          (.close server))))))

(deftest send-webhook-does-not-follow-redirects
  ;; Redirect responses should be surfaced to the caller as-is. Following them
  ;; can change request semantics and opens a second outbound hop that needs
  ;; its own policy.
  (with-redefs [smokescreen/bad-ip? (constantly false)]
    (let [server (doto (MockWebServer.) (.start))]
      (try
        (.enqueue server (.. (MockResponse$Builder.)
                             (code 302)
                             (addHeader "Location" "/hook-2")
                             (build)))
        (.enqueue server (.build (MockResponse$Builder.)))
        (let [body-bytes (.getBytes "{\"event\":\"create\"}" StandardCharsets/UTF_8)
              url (str "http://127.0.0.1.nip.io:" (.getPort server) "/hook")
              attempt (webhook-sender/send-webhook url (random-uuid) 0 body-bytes)]
          (is (= {:success? false
                  :status-code 302}
                 (select-keys attempt [:success? :status-code])))
          (is (= 1 (.getRequestCount server))))
        (finally
          (.close server))))))

(deftest validate-url-test
  (is (nil? (webhook-sender/validate-url "https://example.com/hook"))
      "valid public url succeeds")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://127.0.0.1.nip.io"))
      "loopback IP via nip.io is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://10.0.0.1.nip.io"))
      "private IP via nip.io is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://169.254.169.254.nip.io"))
      "ec2 metadata IP via nip.io is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://127.0.0.1"))
      "loopback literal IPv4 host is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://10.0.0.1"))
      "private literal IPv4 host is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://169.254.169.254"))
      "metadata literal IPv4 host is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url "https://[::1]"))
      "loopback literal IPv6 host is rejected")

  (is (thrown-with-msg? clojure.lang.ExceptionInfo
                        #"Could not resolve URL"
                        (webhook-sender/validate-url
                         (str "https://"
                              (crypt-util/random-hex 16) "."
                              (crypt-util/random-hex 16))))
      "non-resolvable host is rejected"))

(deftest safe-get-caps-response-body
  ;; Bypass smokescreen so we can route to a local MockWebServer via nip.io, and
  ;; shrink the cap so we don't have to allocate a multi-MB body.
  (with-redefs [smokescreen/bad-ip? (constantly false)
                webhook-sender/max-response-bytes 16]
    (let [server (doto (MockWebServer.) (.start))]
      (try
        (.enqueue server (.. (MockResponse$Builder.) (body "small body") (build)))
        (let [url (str "http://127.0.0.1.nip.io:" (.getPort server) "/ok")
              resp (webhook-sender/safe-get url)]
          (is (= {:success? true :status 200 :body "small body"}
                 (select-keys resp [:success? :status :body]))
              "a body within the cap is returned intact"))

        ;; chunked transfer encoding => no Content-Length header
        (.enqueue server (.. (MockResponse$Builder.)
                             (chunkedBody ^String (apply str (repeat 100 \a)) 8)
                             (build)))
        (let [url (str "http://127.0.0.1.nip.io:" (.getPort server) "/big")]
          (is (thrown-with-msg? clojure.lang.ExceptionInfo
                                #"exceeds size limit"
                                (webhook-sender/safe-get url))
              "a body over the cap is rejected even without Content-Length"))
        (finally
          (.close server))))))

(defn- loopback? [^java.net.InetAddress ip]
  (.isLoopbackAddress ip))

(deftest resolve-hostname-uses-system-dns-without-doh
  (let [executor (java.util.concurrent.Executors/newVirtualThreadPerTaskExecutor)]
    (try
      (is (every? loopback? (webhook-sender/resolve-hostname executor [] "localhost")))
      (is (seq (webhook-sender/resolve-hostname executor [] "localhost")))
      (finally
        (.shutdownNow executor)))))

(defn- nxdomain-response
  "A DNS-over-HTTPS answer with RCODE 3 (NXDOMAIN): a 12-byte DNS header with
   the response bit set and no records."
  []
  (let [^bytes header (byte-array (map unchecked-byte [0 0 0x81 0x83 0 0 0 0 0 0 0 0]))]
    (.. (MockResponse$Builder.)
        (setHeader "Content-Type" "application/dns-message")
        (body (doto (Buffer.) (.write header)))
        (build))))

(defn- doh-failure
  "The exception a failed DoH lookup ends in, or nil when it resolved."
  [executor clients hostname]
  (try
    (webhook-sender/resolve-hostname executor clients hostname)
    nil
    (catch ExecutionException e
      e)))

;; A failed DoH lookup must be final. If it fell back to the system resolver, a
;; user-supplied URL could reach names that only exist inside the network.
(deftest doh-failure-never-reaches-system-dns
  (let [executor (java.util.concurrent.Executors/newVirtualThreadPerTaskExecutor)
        system-lookups (atom [])
        server (doto (MockWebServer.) (.start))]
    (try
      (with-redefs [webhook-sender/system-dns-lookup
                    (fn [hostname]
                      (swap! system-lookups conj hostname)
                      [(InetAddress/getByName "203.0.113.7")])]
        ;; One answer for the A query and one for the AAAA query.
        (.enqueue server (nxdomain-response))
        (.enqueue server (nxdomain-response))
        (let [doh-url (str "http://127.0.0.1:" (.getPort server) "/dns-query")
              clients (webhook-sender/make-dns-clients executor [doh-url])
              cause (some-> (doh-failure executor clients "missing.example.com") ex-cause)]
          (is (instance? UnknownHostException cause) "NXDOMAIN fails the lookup")
          (is (some-> cause ex-message (string/includes? "NXDOMAIN")))
          (is (pos? (.getRequestCount server)) "the DoH endpoint answered"))

        ;; Nothing listens on port 1, so the DoH endpoint is unreachable.
        (let [unreachable ["http://127.0.0.1:1/dns-query"]
              clients (webhook-sender/make-dns-clients executor unreachable)
              dns (webhook-sender/make-dns-resolver executor unreachable)]
          (is (some? (doh-failure executor clients "missing.example.com"))
              "an unreachable DoH endpoint fails the lookup")
          ;; A single-label name, the kind a search domain or Docker's DNS expands.
          (is (some? (doh-failure executor clients "intranet")))
          (is (thrown? ExecutionException (.lookup dns "intranet"))))

        (is (= [] @system-lookups)))
      (finally
        (.close server)
        (.shutdownNow executor)))))

(deftest system-dns-resolver-still-filters-bad-ips
  (let [executor (java.util.concurrent.Executors/newVirtualThreadPerTaskExecutor)
        dns (webhook-sender/make-dns-resolver executor [])]
    (try
      (is (empty? (.lookup dns "localhost")))
      (finally
        (.shutdownNow executor)))))

(deftest invalid-dns-over-https-url-is-rejected
  (let [executor (java.util.concurrent.Executors/newVirtualThreadPerTaskExecutor)]
    (try
      (is (thrown-with-msg? clojure.lang.ExceptionInfo
                            #"SIDEKICK_DNS_OVER_HTTPS_URLS"
                            (webhook-sender/make-dns-clients executor ["not a url"])))
      (finally
        (.shutdownNow executor)))))
