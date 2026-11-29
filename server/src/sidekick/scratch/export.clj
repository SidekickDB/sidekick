(ns sidekick.scratch.export
  (:require [honey.sql :as hsql]
            [sidekick.jdbc.sql :as sql]
            [sidekick.util.json :as json]
            [next.jdbc :as next-jdbc]))

(defn export-app [conn app-id]
  {:app (sql/select-one conn (hsql/format {:select :*
                                           :from :apps
                                           :where [:= :id app-id]}))
   :triples (sql/select conn (hsql/format {:select :*
                                           :from :triples
                                           :where [:= :app_id app-id]}))
   :attrs (sql/select conn (hsql/format {:select :*
                                         :from :attrs
                                         :where [:= :app_id app-id]}))
   :rules (sql/select conn (hsql/format {:select :*
                                         :from :rules
                                         :where [:= :app_id app-id]}))
   :idents (sql/select conn (hsql/format {:select :*
                                          :from :idents
                                          :where [:= :app_id app-id]}))})

(defn import-app [conn-pool creator-id {:keys [app triples attrs rules idents]}]
  (next-jdbc/with-transaction [conn conn-pool]
    (sql/execute! conn (hsql/format {:insert-into :apps
                                     :values [{:id (:id app)
                                               :title (:title app)
                                               :creator_id creator-id}]}))
    (sql/execute! conn (hsql/format {:insert-into :app_admin_tokens
                                     :values [{:app_id (:id app)
                                               :token (random-uuid)}]}))
    (sql/execute! conn (hsql/format {:insert-into :attrs
                                     :values (map (fn [a]
                                                    (-> a
                                                        (dissoc :inferred_types)
                                                        (update :checked_data_type (fn [c]
                                                                                     [:cast c :checked_data_type]))))
                                                  attrs)}))
    (sql/execute! conn (hsql/format {:insert-into :idents
                                     :values idents}))
    (sql/execute! conn (hsql/format {:insert-into :rules
                                     :values (map (fn [rule]
                                                    (update rule :code (fn [code]
                                                                         [:cast (json/->json code) :jsonb])))
                                                  rules)}))
    (doseq [triples (partition-all 5000 triples)]
      (sql/execute! conn (hsql/format {:insert-into :triples
                                       :values (map (fn [t]
                                                      (-> t
                                                          (update :checked_data_type (fn [c]
                                                                                       [:cast c :checked_data_type]))
                                                          (update :value (fn [v]
                                                                           [:cast (json/->json v) :jsonb]))))
                                                    triples)})))))
