(ns sidekick.stripe-webhook
  (:require
   [sidekick.config :as config]
   [sidekick.model.app :as app-model]
   [sidekick.model.sidekick-subscription :as sidekick-subscription-model]
   [sidekick.model.sidekick-user :as sidekick-user-model]
   [sidekick.model.org :as org-model]
   [sidekick.plans :as plans]
   [sidekick.postmark :as postmark]
   [sidekick.stripe :as stripe]
   [sidekick.util.json :refer [<-json]]
   [sidekick.util.tracer :as tracer]
   [sidekick.util.uuid :as uuid-util]
   [ring.util.http-response :as response]
   [ring.util.request :refer [body-string]]
   [clojure.string :as string]
   [clojure.tools.logging :as log])
  (:import
   (com.google.gson JsonSyntaxException)
   (com.stripe.exception SignatureVerificationException)
   (com.stripe.model Event)
   (com.stripe.net Webhook)))

;; SidekickDB: each billing event is a structured log line and, when the
;; dashboard sender (SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL, _NAME) and the
;; superuser (SIDEKICK_SUPERUSER_EMAIL) are both set, a mail from the one to
;; the other. Upstream pinged its Discord channels and mailed between its own
;; addresses, on its :prod env only.
(defn email-addresses []
  (let [{:keys [email] :as sender} (config/dashboard-email-sender)
        to (config/superuser-email)]
    (when (and email to)
      {:from (postmark/structured->email-str sender)
       :to to})))

(defn- send-billing-email! [subject html]
  (if-let [addresses (email-addresses)]
    (postmark/send! (assoc addresses :subject subject :html html))
    (log/infof "Not sending billing email %s: SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL or SIDEKICK_SUPERUSER_EMAIL is unset" subject)))

;; App and organisation titles and emails are chosen by customers; they go
;; into the mail's html escaped.
(defn- escape-html [s]
  (-> (str s)
      (string/replace "&" "&amp;")
      (string/replace "<" "&lt;")
      (string/replace ">" "&gt;")
      (string/replace "\"" "&quot;")))

(defn- notify-operator!
  "Logs the billing event and mails the operator when `html` is given. A mail
   that fails is logged and does not fail the webhook."
  [event-name attributes subject html]
  (tracer/record-info! {:name event-name
                        :attributes (assoc attributes :msg subject)})
  (when html
    (try
      (send-billing-email! subject html)
      (catch Throwable t
        (tracer/record-exception-span! t {:name "stripe-webhook/billing-email-failed"
                                          :attributes {:event-name event-name}})))))

(defn- subject-title [{:keys [org-id app-id]}]
  (cond app-id
        (:title (app-model/get-by-id {:id app-id}))
        org-id
        (:title (org-model/get-by-id {:id org-id}))))

(defn- subject-kind [{:keys [org-id app-id]}]
  (cond org-id "org"
        app-id "app"
        :else "unknown"))

(defn ping-js-on-new-customer [{:keys [user-id org-id app-id] :as ids}]
  (let [{email :email} (sidekick-user-model/get-by-id {:id user-id})
        message (format "New subscription for %s `%s` by `%s`"
                        (subject-kind ids)
                        (subject-title ids)
                        email)]
    (notify-operator!
     "stripe-webhook/new-subscription"
     {:user-id user-id :org-id org-id :app-id app-id :email email}
     message
     (str "<div>
             <p>" (escape-html message) "</p>
             <p>Email: " (escape-html email) "</p>
           </div>"))))

(defn ping-js-on-churned-customer [{:keys [user-id org-id app-id] :as ids}]
  (let [{email :email} (sidekick-user-model/get-by-id {:id user-id})
        message (format "Subscription cancelled for %s `%s` by `%s`"
                        (subject-kind ids)
                        (subject-title ids)
                        email)]
    (notify-operator!
     "stripe-webhook/subscription-cancelled"
     {:user-id user-id :org-id org-id :app-id app-id :email email}
     message
     (str "<div>
             <p>" (escape-html message) "</p>
             <p>Email: " (escape-html email) "</p>
           </div>"))))

(defn ping-on-paid-app-tranferred-to-org [{:keys [user-id transfer-org-id app-id]}]
  (let [{email :email} (sidekick-user-model/get-by-id {:id user-id})
        app-title (:title (app-model/get-by-id {:id app-id}))
        org-title (:title (org-model/get-by-id {:id transfer-org-id}))
        message (format "Paid app `%s` by `%s` transferred to unpaid app in paid org `%s`."
                        app-title
                        email
                        org-title)]
    (notify-operator!
     "stripe-webhook/paid-app-transferred-to-org"
     {:user-id user-id :org-id transfer-org-id :app-id app-id :email email}
     message
     nil)))

(defn ping-on-balance-changed [{:keys [org-id previous-balance new-balance email]}]
  (let [org-title (when org-id
                    (when-let [org (org-model/get-by-id {:id org-id})]
                      (format "organization `%s`" (:title org))))
        message (format "Customer balance for %s `%s` went from %s to %s (negative numbers are credits)."
                        (or org-title "")
                        email
                        previous-balance
                        new-balance)]
    (notify-operator!
     "stripe-webhook/balance-changed"
     {:org-id org-id :email email
      :previous-balance previous-balance :new-balance new-balance}
     message
     (str "<div><p>" (escape-html message) "</p></div>"))))

(defn credit-org-for-paid-apps [{:keys [org-id org-subscription-id org-customer-id]}]
  (doseq [{:keys [app_id
                  stripe_customer_id
                  stripe_subscription_id]} (org-model/pro-app-subscriptions {:org-id org-id})]
    (tracer/with-span! {:name "stripe-webhook/credit-org-for-paid-apps"
                        :attributes {:org-id org-id
                                     :app-customer-id stripe_customer_id
                                     :app-subscription-id stripe_subscription_id
                                     :app-id app_id}}
      (stripe/cancel-subscription-and-credit-customer
       {:app-customer-id stripe_customer_id
        :app-subscription-id stripe_subscription_id
        :org-id org-id
        :org-customer-id org-customer-id
        :org-subscription-id org-subscription-id}))))

(defn- processed-event?
  [event-id]
  (sidekick-subscription-model/get-by-event-id {:event-id event-id}))

(defn handle-stripe-webhook-event
  [{:keys [id type data] :as _event}]
  (tracer/with-span! {:name "stripe-webhook/handle-event"
                      :attributes {:event-id id
                                   :event-type type}}
    (if (processed-event? id)
      (tracer/add-data! {:attributes {:already-processed? true}})
      (let [{customer-id :customer
             subscription-id :subscription
             metadata :metadata}
            (:object data)

            shared {:user-id (uuid-util/coerce (:user-id metadata))
                    :app-id (uuid-util/coerce (:app-id metadata))
                    :org-id (uuid-util/coerce (:org-id metadata))
                    :stripe-customer-id customer-id
                    :stripe-subscription-id subscription-id
                    :stripe-event-id id}

            subscription-type-id (when (string? (:subscription-type-id metadata))
                                   (parse-long (:subscription-type-id metadata)))]
        (case type
          "checkout.session.completed"
          (let [{:keys [user-id app-id org-id]} shared
                opts (assoc shared :subscription-type-id subscription-type-id)]
            (sidekick-subscription-model/create! opts)
            (ping-js-on-new-customer {:user-id user-id
                                      :app-id app-id
                                      :org-id org-id})
            (when (and org-id (= subscription-type-id plans/STARTUP_SUBSCRIPTION_TYPE))
              (credit-org-for-paid-apps {:org-id org-id
                                         :org-subscription-id subscription-id
                                         :org-customer-id customer-id}))
            (tracer/add-data! {:attributes opts}))

          "customer.subscription.deleted"
          (let [opts (assoc shared :subscription-type-id plans/FREE_SUBSCRIPTION_TYPE)
                {:keys [user-id app-id org-id]} opts]
            (when (and app-id (app-model/get-by-id {:id app-id}))
              (sidekick-subscription-model/create! opts))
            (when (and org-id (org-model/get-by-id  {:id org-id}))
              (sidekick-subscription-model/create! opts))
            (case (get-in data [:object :metadata :cancel-reason])
              "transfer-app-to-org"
              (ping-on-paid-app-tranferred-to-org {:user-id user-id
                                                   :app-id app-id
                                                   :transfer-org-id (some-> data
                                                                            :object
                                                                            :metadata
                                                                            :transfer-org-id
                                                                            parse-uuid)})

              (ping-js-on-churned-customer {:user-id user-id
                                            :app-id app-id
                                            :org-id org-id}))
            (tracer/add-data! {:attributes opts}))

          "customer.updated"
          (when-let [previous-balance (get-in data [:previous_attributes :balance])]
            (let [opts {:previous-balance previous-balance
                        :new-balance (get-in data [:object :balance])
                        :org-id (some-> data
                                        :object
                                        :metadata
                                        :sidekick_org_id
                                        (parse-uuid))
                        :email (get-in data [:object :email])}]
              (tracer/add-data! {:attributes opts})
              (ping-on-balance-changed opts)))

          (tracer/add-data! {:attributes {:skipped-event? true}}))))))

(defn webhook
  [{:keys [headers] :as req}]
  ;; SidekickDB: without the Stripe settings there is no webhook: 404, and the
  ;; body is not read. A body whose signature does not verify is a 400
  ;; (upstream: an uncaught exception).
  (if-not (config/billing-enabled?)
    (response/not-found {:message "Billing is not configured on this server."})
    (let [sig (get headers "stripe-signature")
          body-str (body-string req)
          ^Event event (when sig
                         (try
                           (Webhook/constructEvent
                            body-str
                            sig
                            (config/stripe-webhook-secret))
                           (catch SignatureVerificationException _
                             nil)
                           (catch JsonSyntaxException _
                             nil)))]
      (if-not event
        (response/bad-request {:message "The Stripe signature is missing or does not match."})
        (let [clj-event (<-json body-str true)]
          (handle-stripe-webhook-event clj-event)
          (response/ok {:received true}))))))
