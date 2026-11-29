(ns sidekick.model.shared-oauth-client
  "Shared OAuth credentials that the server provides to app developers so
   they can test OAuth (Google, etc.) without setting up their own
   client in the provider's console.

   Credentials live in the config file
   (`resources/config/override.edn`) under
   `:shared-oauth-clients`. They are decrypted once at startup alongside
   every other config secret, so the runtime lookup is an in-process
   read with no DB round-trip.

   Each entry has the shape:

     {:provider_name \"google\"
      :client_id     \"...apps.googleusercontent.com\"
      :client_secret <Secret>}  ;; already decrypted by config-edn

   Keys are snake_case so they line up with the oauth-client row we
   read from Postgres, letting callers mix the two without renaming.

   To add a provider, put its entry in `override.edn`. `:client_secret`
   may be a plain string, or, when the override has a `:hybrid-keyset`,
   an encrypted value: run `make encrypt-secret-dev`, paste the
   plaintext, and use the resulting `{:enc \"...\"}`."
  (:require
   [sidekick.config :as config]
   [sidekick.model.app-user :as app-user-model]
   [sidekick.util.exception :as ex]))

(defn get-shared-credential [provider-name]
  (->> (config/shared-oauth-clients)
       (filter #(= (:provider_name %) provider-name))
       first))

(defn get-shared-credential! [provider-name]
  (ex/assert-record! (get-shared-credential provider-name)
                     :shared-oauth-client
                     {:provider-name provider-name}))

(def shared-credentials-user-limit 100)

(defn assert-shared-credentials-allowed!
  "Shared dev credentials are strictly meant for development. Once an
   app has `shared-credentials-user-limit` users signed up, we refuse
   new sign-ups and new shared-credential clients so apps don't quietly
   ride on our shared OAuth client in production. At that point the
   user is expected to add their own client_id and client_secret."
  [app-id]
  (when (app-user-model/users-at-least? {:app-id app-id
                                         :n shared-credentials-user-limit})
    (ex/throw-validation-err!
     :shared-credentials
     app-id
     [{:message (str "Shared dev credentials are limited to "
                     shared-credentials-user-limit
                     " users. Please add your own client_id and client_secret in the dashboard.")}])))
