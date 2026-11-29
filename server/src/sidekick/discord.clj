(ns sidekick.discord
  (:require
   [sidekick.config :as config]
   [clj-http.client :as clj-http]
   [sidekick.util.json :refer [->json]]
   [sidekick.util.tracer :as tracer]))

;; # Setting up a bot on discord:
;; Go to https://discord.com/developers/applications
;; Create a team if you haven't already
;; Create an app
;; Nav to [App] > Installation - add scopes: "application.commands", "bot", add perms: "Send Messages"
;; Nav to [App] > Bot - copy/reset the token (this is `config/discord-token`)
;; Nav to [App] > Installation - Copy the Discord-Provided Install Link
;; Nav to the install link, add it to your server
;; You'll need to manually add the bot to private channels, too

;; SidekickDB: a message goes out only when the token and the channel's id
;; (SIDEKICK_DISCORD_*_CHANNEL_ID, no defaults) are both set.
(defn sendable? [channel-id]
  (boolean (and (config/discord-enabled?) channel-id)))

(defn- record-disabled! [message]
  (tracer/with-span! {:name "discord/send-disabled"
                      :attributes {:message message}}
    (tracer/record-info!
     {:name "discord-send-disabled"
      :attributes
      {:msg
       (str "Discord is disabled: set secret-discord-token in the config and "
            "the channel's SIDEKICK_DISCORD_*_CHANNEL_ID to enable it.")}})))

(defn send! [channel-id message]
  (if-not (sendable? channel-id)
    (record-disabled! message)
    (tracer/with-span! {:name "discord/send"
                        :attributes {:message message}}
      (clj-http/post
       (str
        "https://discordapp.com/api/channels/"
        channel-id
        "/messages")
       {:coerce :always
        :as :json
        :headers {"Authorization" (str "Bot" " " (config/secret-discord-token))
                  "Content-Type" "application/json"}
        :body (->json {:content message})}))))

(defn send-with-files!
  [channel-id files message]
  (if-not (sendable? channel-id)
    (record-disabled! message)
    (tracer/with-span! {:name "discord/send-with-files"
                        :attributes {:message message}}
      (clj-http/post
       (str
        "https://discordapp.com/api/channels/"
        channel-id
        "/messages")
       {:coerce :always
        :multipart (concat [{:name "payload_json"
                             :content (->json {:content message})
                             :mime-type "application/json"
                             :encoding "UTF-8"}]
                           (for [{:keys [name content-type content]} files]
                             {:name name
                              :content content
                              :content-type content-type
                              :encoding "utf-8"}))
        :accept :json
        :headers {"Authorization" (str "Bot" " " (config/secret-discord-token))}}))))

;; Instructions for finding a user id and formatting it for a mention:
;; https://chatgpt.com/share/67081219-2e0c-8007-9fe0-4c0f6bacf26c
(def mention-constants
  {:dww "<@235826349607092224>"
   :nezaj "<@149718000281452545>"
   :stopa "<@150691007019614218>"
   :instateam "<@&1031959593066172477>"})

(def send-agent (agent nil))

(defn send-async! [channel-id message]
  (send-off send-agent (fn [_]
                         (try
                           (send! channel-id message)
                           (catch Throwable t
                             (tracer/record-exception-span! t {:name "send-discord-message"}))))))

(defn errors-channel-id
  "SidekickDB: there is no :prod environment; the errors channel when set,
   else the debug channel."
  []
  (or config/discord-errors-channel-id
      config/discord-debug-channel-id))

(defn send-error-async! [message]
  (send-async! (errors-channel-id) message))

(comment
  (send! config/discord-debug-channel-id "test")
  (send-async! config/discord-debug-channel-id (format "%s testing user mention"
                                                       (:dww mention-constants))))
