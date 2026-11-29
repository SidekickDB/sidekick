(ns sidekick.scripts.mail-daemons-test
  "SidekickDB: the analytics summary, the welcome email and the billing mails
   of the Stripe webhook use the operator's settings, and send nothing when a
   needed one is unset."
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [sidekick.config :as config]
   [sidekick.flags :as flags]
   [sidekick.model.app :as app-model]
   [sidekick.model.sidekick-user :as sidekick-user-model]
   [sidekick.postmark :as postmark]
   [sidekick.scripts.analytics :as analytics]
   [sidekick.scripts.welcome-email :as welcome-email]
   [sidekick.stripe-webhook :as stripe-webhook]))

(deftest analytics-addresses
  (testing "from the dashboard sender to the superuser"
    (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email "ops@example.com"})
                  config/superuser-email (constantly "owner@example.com")]
      (is (= {:from "Ops <ops@example.com>" :to "owner@example.com"}
             (analytics/email-addresses)))))
  (testing "nothing without a sender or a superuser"
    (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email nil})
                  config/superuser-email (constantly "owner@example.com")]
      (is (nil? (analytics/email-addresses)))
      (is (nil? (analytics/prepare-email))))
    (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email "ops@example.com"})
                  config/superuser-email (constantly nil)]
      (is (nil? (analytics/email-addresses))))))

(deftest welcome-email-envelope
  (testing "from the dashboard sender, reply-to when set"
    (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email "ops@example.com"})
                  config/email-reply-to (constantly "help@example.com")]
      (is (= {:from "Ops <ops@example.com>" :reply-to "help@example.com"}
             (welcome-email/email-envelope))))
    (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email "ops@example.com"})
                  config/email-reply-to (constantly nil)]
      (is (= {:from "Ops <ops@example.com>"} (welcome-email/email-envelope)))))
  (testing "nothing without a sender"
    (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email nil})]
      (is (nil? (welcome-email/email-envelope))))))

(deftest excluded-accounts
  (with-redefs [flags/get-emails (constantly {:test ["t@example.com"]
                                              :team ["team@example.com"]
                                              :friend ["friend@example.com"]
                                              :power-user ["power@example.com"]})]
    (testing "the totals leave out test, team and friend accounts, not power users"
      (is (= ["t@example.com" "team@example.com" "friend@example.com"]
             (analytics/count-excluded-emails))))
    (testing "the leaderboard also leaves out power users"
      (is (= ["t@example.com" "team@example.com" "friend@example.com" "power@example.com"]
             (analytics/excluded-emails))))))

(deftest stripe-billing-emails
  (let [sent (atom [])
        ping! (fn []
                (reset! sent [])
                (stripe-webhook/ping-js-on-new-customer {:user-id (random-uuid) :app-id (random-uuid)})
                (stripe-webhook/ping-js-on-churned-customer {:user-id (random-uuid) :app-id (random-uuid)})
                @sent)]
    (with-redefs [config/prod? (constantly true)
                  stripe-webhook/send-discord! (constantly nil)
                  sidekick-user-model/get-by-id (constantly {:email "customer@example.com"})
                  app-model/get-by-id (constantly {:title "An app"})
                  postmark/send! (fn [m] (swap! sent conj m))]
      (testing "from the dashboard sender to the superuser"
        (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email "ops@example.com"})
                      config/superuser-email (constantly "owner@example.com")]
          (is (= {:from "Ops <ops@example.com>" :to "owner@example.com"}
                 (stripe-webhook/email-addresses)))
          (is (= [{:from "Ops <ops@example.com>" :to "owner@example.com"}
                  {:from "Ops <ops@example.com>" :to "owner@example.com"}]
                 (map #(select-keys % [:from :to]) (ping!))))))
      (testing "nothing without a sender or a superuser"
        (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email nil})
                      config/superuser-email (constantly "owner@example.com")]
          (is (nil? (stripe-webhook/email-addresses)))
          (is (empty? (ping!))))
        (with-redefs [config/dashboard-email-sender (constantly {:name "Ops" :email "ops@example.com"})
                      config/superuser-email (constantly nil)]
          (is (empty? (ping!))))))))

(deftest no-upstream-addresses
  (doseq [f ["src/sidekick/scripts/analytics.clj" "src/sidekick/scripts/welcome_email.clj"
             "src/sidekick/stripe_webhook.clj"]]
    (is (not (string/includes? (slurp f) (str "instantdb" ".com"))) f)))

(deftest welcome-bodies-name-no-one
  (doseq [body [welcome-email/html-body-personal welcome-email/text-body-personal
                welcome-email/html-body-business welcome-email/text-body-business]
          s ["Joe" "Stopa" "founders" "@"]]
    (is (not (string/includes? body s)) s)))
