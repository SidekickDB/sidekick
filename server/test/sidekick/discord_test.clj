(ns sidekick.discord-test
  (:require
   [clj-http.client :as clj-http]
   [clojure.test :refer [deftest is testing]]
   [sidekick.config :as config]
   [sidekick.discord :as discord]
   [sidekick.honeycomb-api :as honeycomb-api]))

(deftest send-needs-token-and-channel
  (let [posts (atom 0)]
    (with-redefs [clj-http/post (fn [& _] (swap! posts inc) {:status 200})]
      (testing "no token"
        (with-redefs [config/discord-enabled? (constantly false)]
          (is (not (discord/sendable? "123")))
          (discord/send! "123" "hello")
          (is (= 0 @posts))))
      (testing "token but no channel id"
        (with-redefs [config/discord-enabled? (constantly true)]
          (is (not (discord/sendable? nil)))
          (discord/send! nil "hello")
          (is (= 0 @posts))))
      (testing "token and channel id"
        (with-redefs [config/discord-enabled? (constantly true)
                      config/secret-discord-token (constantly "token")]
          (is (discord/sendable? "123"))
          (discord/send! "123" "hello")
          (is (= 1 @posts)))))))

(deftest errors-go-to-errors-then-debug
  (let [sent (atom [])]
    (with-redefs [discord/send! (fn [channel-id _message] (swap! sent conj channel-id))
                  config/discord-debug-channel-id "debug"]
      (testing "the errors channel when set"
        (with-redefs [config/discord-errors-channel-id "errors"]
          (is (= "errors" (discord/errors-channel-id)))
          (honeycomb-api/webhook {:body {:status "OK" :result_url "u"}})
          (is (= ["errors"] @sent))))
      (reset! sent [])
      (testing "else the debug channel"
        (with-redefs [config/discord-errors-channel-id nil]
          (is (= "debug" (discord/errors-channel-id)))
          (honeycomb-api/webhook {:body {:status "OK" :result_url "u"}})
          (is (= ["debug"] @sent)))))))
