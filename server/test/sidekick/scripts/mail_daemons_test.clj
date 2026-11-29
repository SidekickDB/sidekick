(ns sidekick.scripts.mail-daemons-test
  "SidekickDB: the analytics summary and the welcome email use the operator's
   settings, and send nothing when a needed one is unset."
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [sidekick.config :as config]
   [sidekick.scripts.analytics :as analytics]
   [sidekick.scripts.welcome-email :as welcome-email]))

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

(deftest no-upstream-addresses
  (doseq [f ["src/sidekick/scripts/analytics.clj" "src/sidekick/scripts/welcome_email.clj"]]
    (is (not (string/includes? (slurp f) (str "instantdb" ".com"))) f)))
