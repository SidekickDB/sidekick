(ns sidekick.model.outreach
  (:require
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.sidekick-user :as sidekick-user-model]))

(defn create!
  ([params] (create! (aurora/conn-pool :write) params))
  ([conn {:keys [user-id]}]
   (sql/execute-one! conn
                    ["INSERT INTO sidekick_user_outreaches (user_id) VALUES (?::uuid)"
                     user-id])))
(defn get-by-user-id
  ([params] (get-by-user-id (aurora/conn-pool :read) params))
  ([conn {:keys [user-id]}]
   (sql/select-one conn ["SELECT * FROM sidekick_user_outreaches WHERE user_id = ?" user-id])))

(defn delete-by-user-id!
  ([params] (delete-by-user-id! (aurora/conn-pool :write) params))
  ([conn {:keys [user-id]}]
   (sql/execute-one! conn
                    ["DELETE FROM sidekick_user_outreaches WHERE user_id = ?::uuid"
                     user-id])))
(comment
  (def u (sidekick-user-model/get-by-email {:email "stopa@instantdb.com"}))
  (delete-by-user-id! {:user-id (:id u)})
  (create! {:user-id (:id u)})
  (get-by-user-id {:user-id (:id u)}))
