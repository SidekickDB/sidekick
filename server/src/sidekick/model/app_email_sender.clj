(ns sidekick.model.app-email-sender
  (:require [sidekick.config :as config]
            [sidekick.email-router :as email-router]
            [sidekick.jdbc.aurora :as aurora]
            [sidekick.jdbc.sql :as sql]
            [sidekick.model.app-email-verification :as verification]
            [sidekick.postmark :as postmark]
            [sidekick.util.exception :as ex])
  (:import (java.util UUID)))

(defn get-by-email
  ([params] (get-by-email (aurora/conn-pool :read) params))
  ([conn {:keys [email]}]
   (sql/select-one conn
                   ["SELECT *
                     FROM app_email_senders
                     WHERE email = ?"
                    email])))

(defn put!
  ([params] (put! (aurora/conn-pool :write) params))
  ([conn {:keys [email name postmark-id]}]
   (sql/execute-one!
    conn
    ["INSERT INTO
        app_email_senders
        (id, email, name, postmark_id)
      VALUES
        (?::uuid, ?, ?, ?)
      ON CONFLICT (email)
      DO UPDATE SET
        name = EXCLUDED.name"
     (UUID/randomUUID) email name postmark-id])))

;; https://postmarkapp.com/developer/api/overview#error-codes

(def postmark-out-of-sync-error-message "Failed to add Postmark Sender Signature because it already exists on Postmark's side but not in our DB. Need to manually fix.  Hint: Is the signature in the prod DB?")

(def postmark-public-domain-error-message "Cannot use public domain email address (e.g. gmail.com) as sender email.")

(def sender-claimed-error-message "We can't use this email address; it's already been claimed by a different user.")

;; SidekickDB: custom sender addresses are Postmark sender signatures. Mail
;; from one must go through Postmark (only Postmark's sender errors fall back
;; to the default sender), and creating one needs the account token.
(def postmark-account-token-missing-error-message "Custom sender addresses need POSTMARK_ACCOUNT_TOKEN, the Postmark account API token, to be set on this server.")

(def provider-names {:resend "Resend" :sendgrid "SendGrid" :sendgrid-hosted "SendGrid"})

(defn custom-sender-unavailable-message
  "Why `email` cannot be a custom sender on this server, or nil if it can."
  [email]
  (let [provider (email-router/provider email)]
    (cond
      (not= :postmark provider)
      (str "Custom sender addresses need Postmark as this server's email provider, but it sends email through "
           (provider-names provider) ".")

      (not (config/postmark-send-enabled?))
      "Custom sender addresses need Postmark as this server's email provider, but POSTMARK_TOKEN is not set, so it sends no email."

      (not (config/postmark-admin-enabled?))
      postmark-account-token-missing-error-message)))

(defn assert-custom-sender-available! [email]
  (when-let [message (custom-sender-unavailable-message email)]
    (ex/throw-validation-err! :sender-email email [{:message message}])))

(defn sync-sender!
  "Given an email, we do our best to sync to postmark. There are a few cases to consider:
      1. The sender exists, but belongs to a different user
            a. In this case we throw
      2. The sender exists in our database, but not in postmark
            a. In this case, we try add to postmark
      3. The sender exists in postmark, but not in our database
            a. In this case, we reach an invariant. This can happen when we add a sender in development
      "
  [{:keys [app-id email name]}]
  ;; SidekickDB: refuse a sender this server cannot send from, before
  ;; calling Postmark's Signatures API.
  (assert-custom-sender-available! email)
  (let [sender (get-by-email {:email email})
        postmark-id (:postmark_id sender)
        postmark-sender (when sender
                          (try
                            (postmark/get-sender! {:id postmark-id})
                            (catch clojure.lang.ExceptionInfo e
                              (if (postmark/signature-not-found? (-> e ex-data :body :ErrorCode))
                                ;; continue, add the sender
                                nil
                                ;; unexpected error
                                (throw e)))))
        postmark-response (if postmark-sender
                            (postmark/edit-sender! {:id postmark-id :name name})
                            (try
                              (postmark/add-sender! {:email email :name name})
                              (catch clojure.lang.ExceptionInfo e
                                (cond
                                  ;; This is bad - it means a signature exists on Postmark's side
                                  ;; but it's ID isn't in our DB
                                  ;; Postmark doesn't allow us to lookup senders via email, only ID
                                  ;; so we need to manually address this
                                  (postmark/signature-exists? e)
                                  (throw (ex-info postmark-out-of-sync-error-message
                                                  {:type :postmark-sync-error
                                                   :message postmark-out-of-sync-error-message
                                                   :e e}))

                                  (postmark/public-domain-email? e)
                                  (ex/throw-validation-err! :sender-email email [{:message postmark-public-domain-error-message}])

                                  :else
                                  (throw e)))))
        postmark-id  (-> postmark-response :body :ID)
        sender (put! {:email email
                      :name name
                      :app-id app-id
                      :postmark-id postmark-id})
        _ (verification/put! {:app-id app-id
                              :sender-id (:id sender)
                              :verified false})]
    {:sender sender}))

(comment
  (postmark/add-sender! {:email "hi@marky.fyi" :name "Marky"})
  (ex-data *e)
  (def r (postmark/list-senders! 50 0))
  (def ss (get-in r [:body :SenderSignatures]))
  (def s (first ss))
  ss
  s
  (postmark/delete-sender! {:id 4718901}))
