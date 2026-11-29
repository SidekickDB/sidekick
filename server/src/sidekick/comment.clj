(ns sidekick.comment)

(defn zeneca-app!
  []
  (let [{:keys [id] :as z} ((resolve 'sidekick.dash.ephemeral-app/create!)
                            {:title "c-zeneca"})]
    ((resolve 'sidekick.data.bootstrap/add-zeneca-to-app!) id)
    z))

(defn empty-app!
  []
  ((resolve 'sidekick.dash.ephemeral-app/create!) {:title "c-empty-app"}))
