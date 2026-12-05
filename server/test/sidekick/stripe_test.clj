(ns sidekick.stripe-test
  (:require
   [clojure.test :as test :refer [deftest is]]
   [sidekick.fixtures :refer [real-stripe-tests? with-empty-app with-org with-user with-pro-app]]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.app :as app-model]
   [sidekick.model.sidekick-stripe-customer :as sidekick-stripe-customer-model]
   [sidekick.model.sidekick-subscription :as sidekick-subscription-model]
   [sidekick.model.org :as org-model]
   [sidekick.util.crypt :as crypt-util]
   [sidekick.util.json :refer [->json <-json <-json-stream]]
   [sidekick.util.tracer :as tracer]
   [sidekick.plans :as plans]
   [sidekick.stripe :as stripe]
   [sidekick.stripe-webhook :as stripe-webhook])
  (:import (com.stripe.model Subscription)
           (io.undertow.io UndertowInputStream)
           (java.io InputStreamReader)))

(defn event-data [{:keys [app-id org-id user-id customer subscription-type-id]}]
  {:object {:customer customer,
            :subscription (str "sub_fake_" (crypt-util/random-hex 8)),
            :metadata {:app-id (str app-id)
                       :user-id (str user-id)
                       :org-id (str org-id)
                       :subscription-type-id (str subscription-type-id)}}})

;; SidekickDB: with a test-mode key in the environment these tests talk to
;; Stripe; without one (CI) the customer is made up and they still run.
(defn with-customers [f]
  (if (real-stripe-tests?)
    (f)
    (with-redefs [stripe/create-customer
                  (fn [_] (str "cus_fake_" (crypt-util/random-hex 8)))]
      (f))))

(defn with-stripe-customer [f]
  (with-customers
    #(with-empty-app
      (fn [{app-id :id creator-id :creator_id}]
        (let [customer (sidekick-stripe-customer-model/get-or-create-for-user! {:user {:id creator-id}})
              customer-id (:id customer)]
          (f (event-data {:app-id app-id
                          :user-id creator-id
                          :customer customer-id
                          :subscription-type-id plans/PRO_SUBSCRIPTION_TYPE})))))))

(defn with-stripe-org-customer [f]
  (with-customers
    #(with-user
      (fn [u]
        (with-org
          (:id u)
          (fn [org]
            (let [customer (sidekick-stripe-customer-model/get-or-create-for-org!
                            {:org org
                             :user-email (:email u)})
                  customer-id (:id customer)]
              (f (event-data {:org-id (:id org)
                              :user-id (:id u)
                              :customer customer-id
                              :subscription-type-id plans/STARTUP_SUBSCRIPTION_TYPE})))))))))

(deftest handle-stripe-events
  (with-stripe-customer
    (fn [data]
      (let [app-id (-> data :object :metadata :app-id parse-uuid)
            upgrade-event {:type "checkout.session.completed"
                           :id (str "evt_upgrade_" (crypt-util/random-hex 8))
                           :data data}
            downgrade-event {:type "customer.subscription.deleted"
                             :id (str "evt_downgrade_" (crypt-util/random-hex 8))
                             :data data}]

        ;; No subscription exists at first
        (is (nil? (sidekick-subscription-model/get-by-app-id {:app-id app-id})))

        ;; Subscription is created
        (stripe-webhook/handle-stripe-webhook-event upgrade-event)
        (let [sub (sidekick-subscription-model/get-by-app-id {:app-id app-id})]
          (is (= "Pro" (:name sub)))
          (is (= (:id sub)
                 (:subscription_id (app-model/get-by-id! {:id app-id})))))

        ;; Subscription is downgraded
        (stripe-webhook/handle-stripe-webhook-event downgrade-event)
        (let [sub (sidekick-subscription-model/get-by-app-id {:app-id app-id})]
          (is (= "Free" (:name sub)))
          (is (= (:id sub)
                 (:subscription_id (app-model/get-by-id! {:id app-id})))))

        ;; Re-processing the upgrade event should not create a new subscription
        (stripe-webhook/handle-stripe-webhook-event upgrade-event)
        (is (= "Free"
               (:name (sidekick-subscription-model/get-by-app-id {:app-id app-id}))))))))

(deftest handle-stripe-events-for-org
  (with-stripe-org-customer
    (fn [data]
      (let [org-id (-> data :object :metadata :org-id parse-uuid)
            upgrade-event {:type "checkout.session.completed"
                           :id (str "evt_upgrade_" (crypt-util/random-hex 8))
                           :data data}
            downgrade-event {:type "customer.subscription.deleted"
                             :id (str "evt_downgrade_" (crypt-util/random-hex 8))
                             :data data}]

        ;; No subscription exists at first
        (is (nil? (sidekick-subscription-model/get-by-org-id {:org-id org-id})))

        ;; Subscription is created
        (stripe-webhook/handle-stripe-webhook-event upgrade-event)
        (let [sub (sidekick-subscription-model/get-by-org-id {:org-id org-id})]
          (is (= "Startup" (:name sub)))
          (is (= (:id sub)
                 (:subscription_id (org-model/get-by-id! {:id org-id})))))

        ;; Subscription is downgraded
        (stripe-webhook/handle-stripe-webhook-event downgrade-event)
        (let [sub (sidekick-subscription-model/get-by-org-id {:org-id org-id})]
          (is (= "Free" (:name sub)))
          (is (= (:id sub)
                 (:subscription_id (org-model/get-by-id! {:id org-id})))))

        ;; Re-processing the upgrade event should not create a new subscription
        (stripe-webhook/handle-stripe-webhook-event upgrade-event)
        (is (= "Free"
               (:name (sidekick-subscription-model/get-by-org-id {:org-id org-id}))))))))

(defn with-setup-credits-subscriptions-for-paid-org [f]
  (with-redefs [stripe-webhook/webhook
                (fn [req]
                  (let [^UndertowInputStream body (:body req)
                        event (->(InputStreamReader. body "UTF-8")
                                 <-json-stream)]
                    (tracer/with-span! {:name "ignore-stripe-webhook-during-test"
                                        :attributes {:event-id (get event "id")
                                                     :type (get event "type")}}
                      {:status 200
                       :body "skipped for test"})))]
    (with-user
      (fn [u]
        (with-org
          (:id u)
          (fn [org]
            (with-pro-app
              {:create-fake-objects? false}
              u
              (fn [app-1-data]
                (with-pro-app
                  {:create-fake-objects? false}
                  u
                  (fn [app-2-data]
                    (sql/execute! (aurora/conn-pool :write)
                                  ["update apps set org_id = ?::uuid, creator_id = null where id in (?::uuid, ?::uuid)"
                                   (:id org)
                                   (:id (:app app-1-data))
                                   (:id (:app app-2-data))])
                    (f {:user u
                        :org org
                        :app-1-data app-1-data
                        :app-2-data app-2-data})))))))))))

(deftest credits-subscriptions-for-paid-org
  (when (real-stripe-tests?)
    (with-setup-credits-subscriptions-for-paid-org
      (fn [{:keys [user org app-1-data app-2-data]}]
        (let [customer (sidekick-stripe-customer-model/get-or-create-for-org!
                        {:org org
                         :user-email (:email user)})
              _ (stripe/add-payment-method-for-test-customer (:id customer))

              {:keys [^Subscription subscription]}
              (stripe/create-startup-subscription {:customer-id (:id customer)
                                                   :org org})

              event (-> {:data {:object {:customer (:id customer)
                                         :subscription (.getId subscription)
                                         :metadata (.getMetadata subscription)}}
                         :id (str "test_evt_" (crypt-util/random-hex 8))
                         :type "checkout.session.completed"}
                        ->json
                        (<-json true))]
          (stripe-webhook/handle-stripe-webhook-event event)
          (is (neg? (.getBalance (stripe/customer (:id customer)))))
          (is (= "canceled" (.getStatus (stripe/subscription (:stripe-subscription-id app-1-data)))))
          (is (= "canceled" (.getStatus (stripe/subscription (:stripe-subscription-id app-2-data))))))))))


(comment
  (test/run-tests *ns*))
