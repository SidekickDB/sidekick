(ns sidekick.billing-test
  "SidekickDB: billing with the operator's own Stripe account. Every Stripe
   call is replaced, and webhook bodies are signed here with a made-up secret,
   so these tests need no Stripe account and run in CI."
  (:require
   [clj-http.client :as http]
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [sidekick.config :as config]
   [sidekick.dash.admin :as dash-admin]
   [sidekick.dash.routes :as routes]
   [sidekick.fixtures :refer [with-empty-app with-org with-user]]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.sidekick-stripe-customer :as sidekick-stripe-customer-model]
   [sidekick.model.sidekick-subscription :as sidekick-subscription-model]
   [sidekick.plans :as plans]
   [sidekick.stripe :as stripe]
   [sidekick.stripe-webhook :as stripe-webhook]
   [sidekick.util.crypt :as crypt-util]
   [sidekick.util.env :as env]
   [sidekick.util.json :refer [->json]])
  (:import
   (javax.crypto Mac)
   (javax.crypto.spec SecretKeySpec)
   (org.apache.commons.codec.binary Hex)))

(def test-settings
  {:secret-key "sk_test_made_up_for_tests"
   :webhook-secret "whsec_made_up_for_tests"
   :pro-price-id "price_pro_made_up"
   :startup-price-id "price_startup_made_up"
   :live-mode? false})

(def all-set
  {"SIDEKICK_STRIPE_SECRET_KEY" "sk_test_abc"
   "SIDEKICK_STRIPE_WEBHOOK_SECRET" "whsec_abc"
   "SIDEKICK_STRIPE_PRO_PRICE_ID" "price_pro"
   "SIDEKICK_STRIPE_STARTUP_PRICE_ID" "price_startup"})

(defn fake-customer-id [_opts]
  (str "cus_fake_" (crypt-util/random-hex 8)))

(defmacro with-billing-on
  "Billing on with made-up settings. A Stripe call that the test does not
   replace fails the test instead of reaching Stripe."
  [& body]
  `(with-redefs [config/stripe-settings (constantly test-settings)
                 stripe/create-customer fake-customer-id
                 stripe/create-checkout-session
                 (fn [_#] (throw (ex-info "unexpected checkout session" {})))
                 stripe/create-portal-session
                 (fn [_#] (throw (ex-info "unexpected portal session" {})))
                 stripe/cancel-subscription-and-credit-customer
                 (fn [_#] (throw (ex-info "unexpected cancel and credit" {})))
                 stripe/customer-balance-by-subscription (constantly 0)]
     ~@body))

(defmacro with-billing-off [& body]
  `(with-redefs [config/stripe-settings (constantly nil)]
     ~@body))

(defn request [user]
  {:throw-exceptions false
   :headers {:Authorization (str "Bearer " (:refresh-token user))
             :Content-Type "application/json"}
   :as :json
   :coerce :always})

(defn app-url [app path]
  (format "%s/dash/apps/%s/%s" config/server-origin (:id app) path))

(defn org-url [org path]
  (format "%s/dash/orgs/%s/%s" config/server-origin (:id org) path))

(defn user-customer-id
  "The user's Stripe customer; the row sidekick_subscriptions points at."
  [user]
  (:id (sidekick-stripe-customer-model/get-or-create-for-user! {:user user})))

(defn org-customer-id [org user]
  (:id (sidekick-stripe-customer-model/get-or-create-for-org! {:org org
                                                               :user-email (:email user)})))

(defn move-app-to-org! [app org]
  (sql/do-execute! (aurora/conn-pool :write)
                   ["update apps set org_id = ?::uuid, creator_id = null where id = ?::uuid"
                    (:id org) (:id app)]))

;; ------
;; Settings

(defn read-settings [env-map]
  (with-redefs [env/getenv (fn [var-name] (get env-map var-name))]
    (config/read-stripe-settings)))

(defn thrown-message [env-map]
  (try
    (read-settings env-map)
    nil
    (catch clojure.lang.ExceptionInfo e
      (ex-message e))))

(deftest stripe-settings-from-the-environment
  (testing "none set: billing is off"
    (is (nil? (read-settings {})))
    (is (nil? (read-settings (zipmap (keys all-set) (repeat "  "))))))

  (testing "all set: billing is on, in the mode the key says"
    (is (= {:secret-key "sk_test_abc"
            :webhook-secret "whsec_abc"
            :pro-price-id "price_pro"
            :startup-price-id "price_startup"
            :live-mode? false}
           (read-settings all-set)))
    (is (true? (:live-mode? (read-settings (assoc all-set "SIDEKICK_STRIPE_SECRET_KEY" "sk_live_abc")))))
    (is (true? (:live-mode? (read-settings (assoc all-set "SIDEKICK_STRIPE_SECRET_KEY" "rk_live_abc")))))
    (is (false? (:live-mode? (read-settings (assoc all-set "SIDEKICK_STRIPE_SECRET_KEY" "rk_test_abc"))))))

  (testing "only the secret key set: the message names the three missing variables"
    (let [message (thrown-message (select-keys all-set ["SIDEKICK_STRIPE_SECRET_KEY"]))]
      (is (some? message))
      (is (string/includes? message "Missing: SIDEKICK_STRIPE_WEBHOOK_SECRET, SIDEKICK_STRIPE_PRO_PRICE_ID, SIDEKICK_STRIPE_STARTUP_PRICE_ID."))
      (is (not (string/includes? message "sk_test_abc")))))

  (testing "any one missing stops the server"
    (doseq [var-name (keys all-set)]
      (let [message (thrown-message (dissoc all-set var-name))]
        (is (some? message) var-name)
        (is (string/includes? (str message) (str "Missing: " var-name ".")) var-name))))

  (testing "a value that does not look right stops the server, without printing it"
    (doseq [[var-name bad] [["SIDEKICK_STRIPE_SECRET_KEY" "pk_test_abc"]
                            ["SIDEKICK_STRIPE_SECRET_KEY" "sk_abc"]
                            ["SIDEKICK_STRIPE_WEBHOOK_SECRET" "secret_value"]
                            ["SIDEKICK_STRIPE_PRO_PRICE_ID" "prod_abc"]
                            ["SIDEKICK_STRIPE_STARTUP_PRICE_ID" "plan_abc"]]]
      (let [message (thrown-message (assoc all-set var-name bad))]
        (is (some? message) var-name)
        (is (string/includes? (str message) (str var-name " must be")) var-name)
        (is (not (string/includes? (str message) bad)) var-name)))))

;; ------
;; Billing off

(deftest billing-off-keeps-the-included-plans
  (with-billing-off
    (with-redefs [stripe/create-checkout-session
                  (fn [_] (throw (ex-info "unexpected checkout session" {})))
                  stripe/create-portal-session
                  (fn [_] (throw (ex-info "unexpected portal session" {})))]
      (with-user
        (fn [user]
          (with-empty-app
            (:id user)
            (fn [app]
              (testing "the billing response says so"
                (let [billing (:body (http/get (app-url app "billing") (request user)))]
                  (is (true? (:self-hosted-plan-enabled billing)))
                  (is (false? (:billing-enabled billing)))
                  (is (= "Free" (:subscription-name billing)))))

              (testing "the included plan activates"
                (is (= 200 (:status (http/post (app-url app "self_hosted_subscription") (request user)))))
                (let [billing (:body (http/get (app-url app "billing") (request user)))]
                  (is (= "Pro" (:subscription-name billing)))
                  (is (= "self-hosted" (:subscription-source billing)))))

              (testing "checkout and the portal are refused before any Stripe call"
                (is (= 400 (:status (http/post (app-url app "checkout_session") (request user)))))
                (is (= 400 (:status (http/post (app-url app "portal_session") (request user))))))

              (testing "there is no webhook"
                (is (= 404 (:status (http/post (str config/server-origin "/hooks/stripe")
                                               {:throw-exceptions false
                                                :headers {"Stripe-Signature" "t=1,v1=00"
                                                          :Content-Type "application/json"}
                                                :body "{}"}))))))))))))

;; ------
;; Checkout and portal

(deftest app-checkout-and-portal
  (with-billing-on
    (with-user
      (fn [user]
        (with-empty-app
          (:id user)
          (fn [app]
            (testing "the billing response says billing is on"
              (let [billing (:body (http/get (app-url app "billing") (request user)))]
                (is (true? (:billing-enabled billing)))
                (is (false? (:self-hosted-plan-enabled billing)))))

            (testing "checkout uses the Pro price and returns the session's id and url"
              (let [params (atom nil)]
                (with-redefs [stripe/create-checkout-session
                              (fn [p]
                                (reset! params p)
                                {:id "cs_test_app" :url "https://checkout.example.test/cs_test_app"})]
                  (let [resp (http/post (app-url app "checkout_session") (request user))]
                    (is (= 200 (:status resp)))
                    (is (= {:id "cs_test_app" :url "https://checkout.example.test/cs_test_app"}
                           (:body resp)))
                    (is (= [{"price" "price_pro_made_up" "quantity" 1}]
                           (get @params "line_items")))
                    (is (= "subscription" (get @params "mode")))
                    (is (string/starts-with? (get @params "customer") "cus_fake_"))
                    (is (= {"app-id" (:id app)
                            "user-id" (:id user)
                            "subscription-type-id" plans/PRO_SUBSCRIPTION_TYPE}
                           (get @params "metadata")))
                    (is (= (get @params "success_url") (get @params "cancel_url")))))))

            (testing "the portal returns the session's url"
              (let [params (atom nil)]
                (with-redefs [stripe/create-portal-session
                              (fn [p]
                                (reset! params p)
                                {:url "https://portal.example.test/app"})]
                  (let [resp (http/post (app-url app "portal_session") (request user))]
                    (is (= 200 (:status resp)))
                    (is (= {:url "https://portal.example.test/app"} (:body resp)))
                    (is (string/starts-with? (get @params "customer") "cus_fake_"))
                    (is (string/includes? (get @params "return_url") (str (:id app))))))))))))))

(deftest org-checkout-and-portal
  (with-billing-on
    (with-user
      (fn [user]
        (with-org
          (:id user)
          (fn [org]
            (testing "the billing response says billing is on"
              (let [billing (:body (http/get (org-url org "billing") (request user)))]
                (is (true? (:billing-enabled billing)))
                (is (false? (:self-hosted-plan-enabled billing)))))

            (testing "checkout uses the Startup price and returns the session's id and url"
              (let [params (atom nil)]
                (with-redefs [stripe/create-checkout-session
                              (fn [p]
                                (reset! params p)
                                {:id "cs_test_org" :url "https://checkout.example.test/cs_test_org"})]
                  (let [resp (http/post (org-url org "checkout_session") (request user))]
                    (is (= 200 (:status resp)))
                    (is (= {:id "cs_test_org" :url "https://checkout.example.test/cs_test_org"}
                           (:body resp)))
                    (is (= [{"price" "price_startup_made_up" "quantity" 1}]
                           (get @params "line_items")))
                    (is (= {"org-id" (:id org)
                            "user-id" (:id user)
                            "subscription-type-id" plans/STARTUP_SUBSCRIPTION_TYPE}
                           (get @params "metadata")))))))

            (testing "the portal returns the session's url"
              (with-redefs [stripe/create-portal-session
                            (constantly {:url "https://portal.example.test/org"})]
                (let [resp (http/post (org-url org "portal_session") (request user))]
                  (is (= 200 (:status resp)))
                  (is (= {:url "https://portal.example.test/org"} (:body resp))))))))))))

;; ------
;; Webhook

(defn signature-header [^String payload ^String secret]
  (let [timestamp (quot (System/currentTimeMillis) 1000)
        mac (doto (Mac/getInstance "HmacSHA256")
              (.init (SecretKeySpec. (.getBytes secret "UTF-8") "HmacSHA256")))
        signed (.doFinal mac (.getBytes (str timestamp "." payload) "UTF-8"))]
    (str "t=" timestamp ",v1=" (Hex/encodeHexString signed))))

(defn post-webhook
  ([payload] (post-webhook payload (signature-header payload (:webhook-secret test-settings))))
  ([payload signature]
   (http/post (str config/server-origin "/hooks/stripe")
              {:throw-exceptions false
               :headers (cond-> {:Content-Type "application/json"}
                          signature (assoc "Stripe-Signature" signature))
               :body payload})))

(defn event-json [type object & [extra]]
  (->json (merge {:id (str "evt_test_" (crypt-util/random-hex 8))
                  :object "event"
                  :type type
                  :data (merge {:object object} extra)})))

(defn subscription-object [{:keys [customer-id app-id org-id user-id subscription-type-id]}]
  {:customer customer-id
   :subscription (str "sub_fake_" (crypt-util/random-hex 8))
   :metadata (cond-> {:user-id (str user-id)
                      :subscription-type-id (str subscription-type-id)}
               app-id (assoc :app-id (str app-id))
               org-id (assoc :org-id (str org-id)))})

(deftest webhook-checks-the-signature
  (with-billing-on
    (with-user
      (fn [user]
        (with-empty-app
          (:id user)
          (fn [app]
            (let [payload (event-json "checkout.session.completed"
                                      (subscription-object {:customer-id (user-customer-id user)
                                                            :app-id (:id app)
                                                            :user-id (:id user)
                                                            :subscription-type-id plans/PRO_SUBSCRIPTION_TYPE}))]
              (testing "no signature"
                (is (= 400 (:status (post-webhook payload nil)))))
              (testing "a signature made with another secret"
                (is (= 400 (:status (post-webhook payload (signature-header payload "whsec_someone_else"))))))
              (testing "a signature for another body"
                (is (= 400 (:status (post-webhook payload (signature-header "{}" (:webhook-secret test-settings)))))))
              (testing "a body that is not json"
                (is (= 400 (:status (post-webhook "not json" (signature-header "not json" (:webhook-secret test-settings)))))))
              (testing "nothing was processed"
                (is (nil? (sidekick-subscription-model/get-by-app-id {:app-id (:id app)}))))
              (testing "the right signature"
                (is (= 200 (:status (post-webhook payload))))
                (is (= "Pro" (:name (sidekick-subscription-model/get-by-app-id {:app-id (:id app)}))))))))))))

(deftest webhook-handles-each-event
  (with-billing-on
    (let [notices (atom [])]
      (with-redefs [stripe-webhook/ping-js-on-new-customer #(swap! notices conj [:new %])
                    stripe-webhook/ping-js-on-churned-customer #(swap! notices conj [:cancelled %])
                    stripe-webhook/ping-on-balance-changed #(swap! notices conj [:balance %])]
        (with-user
          (fn [user]
            (with-empty-app
              (:id user)
              (fn [app]
                (let [object (subscription-object {:customer-id (user-customer-id user)
                                                   :app-id (:id app)
                                                   :user-id (:id user)
                                                   :subscription-type-id plans/PRO_SUBSCRIPTION_TYPE})
                      upgrade (event-json "checkout.session.completed" object)]
                  (testing "checkout.session.completed subscribes the app"
                    (is (= 200 (:status (post-webhook upgrade))))
                    (let [sub (sidekick-subscription-model/get-by-app-id {:app-id (:id app)})]
                      (is (= "Pro" (:name sub)))
                      (is (= "stripe" (:source sub)))
                      (is (= (:subscription object) (:stripe_subscription_id sub))))
                    (is (= [[:new {:user-id (:id user) :app-id (:id app) :org-id nil}]] @notices)))

                  (testing "customer.subscription.deleted puts the app back on Free"
                    (reset! notices [])
                    (is (= 200 (:status (post-webhook (event-json "customer.subscription.deleted" object)))))
                    (is (= "Free" (:name (sidekick-subscription-model/get-by-app-id {:app-id (:id app)}))))
                    (is (= [[:cancelled {:user-id (:id user) :app-id (:id app) :org-id nil}]] @notices)))

                  (testing "an event that was processed is not processed again"
                    (reset! notices [])
                    (is (= 200 (:status (post-webhook upgrade))))
                    (is (= "Free" (:name (sidekick-subscription-model/get-by-app-id {:app-id (:id app)}))))
                    (is (empty? @notices)))

                  (testing "customer.updated reports a balance change"
                    (reset! notices [])
                    (is (= 200 (:status (post-webhook
                                         (event-json "customer.updated"
                                                     {:object "customer"
                                                      :balance -500
                                                      :email "customer@example.com"
                                                      :metadata {}}
                                                     {:previous_attributes {:balance 0}})))))
                    (is (= [[:balance {:previous-balance 0
                                       :new-balance -500
                                       :org-id nil
                                       :email "customer@example.com"}]]
                           @notices)))

                  (testing "customer.updated without a balance change reports nothing"
                    (reset! notices [])
                    (is (= 200 (:status (post-webhook
                                         (event-json "customer.updated"
                                                     {:object "customer" :balance 0 :metadata {}}
                                                     {:previous_attributes {:email "old@example.com"}})))))
                    (is (empty? @notices)))

                  (testing "any other event is accepted and skipped"
                    (is (= 200 (:status (post-webhook (event-json "invoice.paid" {:object "invoice"})))))
                    (is (empty? @notices))))))))))))

(deftest webhook-subscribes-an-org
  (with-billing-on
    (with-redefs [stripe-webhook/ping-js-on-new-customer (constantly nil)
                  stripe-webhook/ping-js-on-churned-customer (constantly nil)]
      (with-user
        (fn [user]
          (with-org
            (:id user)
            (fn [org]
              (let [object (subscription-object {:customer-id (org-customer-id org user)
                                                 :org-id (:id org)
                                                 :user-id (:id user)
                                                 :subscription-type-id plans/STARTUP_SUBSCRIPTION_TYPE})]
                (is (= 200 (:status (post-webhook (event-json "checkout.session.completed" object)))))
                (is (= "Startup" (:name (sidekick-subscription-model/get-by-org-id {:org-id (:id org)}))))
                (is (= 200 (:status (post-webhook (event-json "customer.subscription.deleted" object)))))
                (is (= "Free" (:name (sidekick-subscription-model/get-by-org-id {:org-id (:id org)}))))))))))))

;; ------
;; A paid app in a paid organisation

(defn subscribe-app! [user app]
  (let [customer-id (user-customer-id user)
        subscription-id (str "sub_fake_" (crypt-util/random-hex 8))]
    (sidekick-subscription-model/create!
     {:user-id (:id user)
      :app-id (:id app)
      :subscription-type-id plans/PRO_SUBSCRIPTION_TYPE
      :stripe-customer-id customer-id
      :stripe-subscription-id subscription-id
      :stripe-event-id (str "evt_fake_" (crypt-util/random-hex 8))})
    {:customer-id customer-id :subscription-id subscription-id}))

(deftest org-checkout-credits-its-paid-apps
  (with-billing-on
    (let [calls (atom [])]
      (with-redefs [stripe-webhook/ping-js-on-new-customer (constantly nil)
                    stripe/cancel-subscription-and-credit-customer
                    (fn [opts]
                      (swap! calls conj opts)
                      {:credit -700})]
        (with-user
          (fn [user]
            (with-org
              (:id user)
              (fn [org]
                (with-empty-app
                  (:id user)
                  (fn [paid-app]
                    (with-empty-app
                      (:id user)
                      (fn [free-app]
                        (let [app-sub (subscribe-app! user paid-app)
                              _ (move-app-to-org! paid-app org)
                              _ (move-app-to-org! free-app org)
                              object (subscription-object {:customer-id (org-customer-id org user)
                                                           :org-id (:id org)
                                                           :user-id (:id user)
                                                           :subscription-type-id plans/STARTUP_SUBSCRIPTION_TYPE})]
                          (is (= 200 (:status (post-webhook (event-json "checkout.session.completed" object)))))
                          (is (= "Startup" (:name (sidekick-subscription-model/get-by-org-id {:org-id (:id org)}))))
                          (testing "the paid app's subscription is cancelled and credited to the organisation, once"
                            (is (= [{:app-customer-id (:customer-id app-sub)
                                     :app-subscription-id (:subscription-id app-sub)
                                     :org-id (:id org)
                                     :org-customer-id (:customer object)
                                     :org-subscription-id (:subscription object)}]
                                   @calls))))))))))))))))

(deftest moving-a-paid-app-into-a-paid-org-credits-the-org
  (with-billing-on
    (let [calls (atom [])]
      (with-redefs [stripe/cancel-subscription-and-credit-customer
                    (fn [opts]
                      (swap! calls conj opts)
                      {:credit -700})]
        (with-user
          (fn [user]
            (with-org
              (:id user)
              (fn [org]
                (with-empty-app
                  (:id user)
                  (fn [app]
                    (let [app-sub (subscribe-app! user app)
                          org-customer (org-customer-id org user)
                          org-subscription-id (str "sub_fake_" (crypt-util/random-hex 8))]
                      (sidekick-subscription-model/create!
                       {:user-id (:id user)
                        :org-id (:id org)
                        :subscription-type-id plans/STARTUP_SUBSCRIPTION_TYPE
                        :stripe-customer-id org-customer
                        :stripe-subscription-id org-subscription-id
                        :stripe-event-id (str "evt_fake_" (crypt-util/random-hex 8))})
                      (let [resp (http/post (app-url app (str "transfer_to_org/" (:id org)))
                                            (request user))]
                        (is (= 200 (:status resp)))
                        (is (= -700 (:credit (:body resp))))
                        (is (= [{:app-customer-id (:customer-id app-sub)
                                 :app-subscription-id (:subscription-id app-sub)
                                 :org-id (:id org)
                                 :org-customer-id org-customer
                                 :org-subscription-id org-subscription-id}]
                               @calls))))))))))))))

;; ------
;; Included plans when billing is switched on

(deftest included-plans-stay-when-billing-is-switched-on
  (with-user
    (fn [user]
      (with-org
        (:id user)
        (fn [org]
          (with-empty-app
            (:id user)
            (fn [app]
              (with-empty-app
                (:id user)
                (fn [other-app]
                  (with-billing-off
                    (is (= 200 (:status (http/post (app-url app "self_hosted_subscription") (request user)))))
                    (is (= 200 (:status (http/post (org-url org "self_hosted_subscription") (request user))))))

                  (with-billing-on
                    (testing "the app and the organisation keep their plan"
                      (let [billing (:body (http/get (app-url app "billing") (request user)))]
                        (is (= "Pro" (:subscription-name billing)))
                        (is (= "self-hosted" (:subscription-source billing)))
                        (is (true? (:billing-enabled billing))))
                      (let [billing (:body (http/get (org-url org "billing") (request user)))]
                        (is (= "Startup" (:subscription-name billing)))
                        (is (= "self-hosted" (:subscription-source billing)))
                        (is (true? (:billing-enabled billing)))))

                    (testing "checkout refuses them: they count as subscribed"
                      (is (= 400 (:status (http/post (app-url app "checkout_session") (request user)))))
                      (is (= 400 (:status (http/post (org-url org "checkout_session") (request user))))))

                    (testing "a new included plan is refused"
                      (is (= 400 (:status (http/post (app-url other-app "self_hosted_subscription") (request user)))))
                      (is (nil? (sidekick-subscription-model/get-by-app-id {:app-id (:id other-app)}))))))))))))))

;; ------
;; Rows from Stripe on a server with billing off

(deftest billing-off-makes-no-stripe-call-for-rows-from-stripe
  ;; Rows a server keeps from a time when billing was on.
  (let [unexpected (fn [what] (fn [& _] (throw (ex-info (str "unexpected " what) {}))))]
    (with-billing-off
      (with-redefs [stripe/create-customer fake-customer-id
                    stripe/customer-balance-by-subscription (unexpected "customer balance")
                    stripe/cancel-subscription-and-credit-customer (unexpected "cancel and credit")
                    stripe/subscriptions (unexpected "subscription list")
                    routes/assert-admin-email! (constantly true)]
        (with-user
          (fn [user]
            (with-org
              (:id user)
              (fn [org]
                (with-empty-app
                  (:id user)
                  (fn [app]
                    (subscribe-app! user app)
                    (sidekick-subscription-model/create!
                     {:user-id (:id user)
                      :org-id (:id org)
                      :subscription-type-id plans/STARTUP_SUBSCRIPTION_TYPE
                      :stripe-customer-id (org-customer-id org user)
                      :stripe-subscription-id (str "sub_fake_" (crypt-util/random-hex 8))
                      :stripe-event-id (str "evt_fake_" (crypt-util/random-hex 8))})

                    (testing "the organisation's billing response has no balance"
                      (let [resp (http/get (org-url org "billing") (request user))]
                        (is (= 200 (:status resp)))
                        (is (= "Startup" (:subscription-name (:body resp))))
                        (is (nil? (:customer-balance (:body resp))))
                        (is (false? (:billing-enabled (:body resp))))))

                    (testing "moving a paid app into a paid organisation attempts no credit"
                      (let [resp (http/post (app-url app (str "transfer_to_org/" (:id org)))
                                            (request user))]
                        (is (= 200 (:status resp)))
                        (is (nil? (:credit (:body resp))))))

                    (testing "the admin pages list no subscriptions"
                      (is (= [] (dash-admin/get-revenue-generating-subscriptions)))
                      (let [resp (http/get (str config/server-origin "/dash/paid") (request user))]
                        (is (= 200 (:status resp)))
                        (is (= [] (:subscriptions (:body resp)))))
                      ;; GET /dash/overview/daily reads Stripe only through
                      ;; get-revenue-generating-subscriptions, checked above.
                      )))))))))))
