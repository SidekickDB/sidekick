(ns sidekick.storage.beta
  (:require [sidekick.flags :as flags]
            [sidekick.config :as config]
            [sidekick.util.exception :as ex]))

(defn assert-storage-enabled! [app-id]
  (if (= :prod (config/get-env))
    (ex/assert-permitted! :storage-enabled? app-id (not (flags/storage-disabled? app-id)))
    true))
