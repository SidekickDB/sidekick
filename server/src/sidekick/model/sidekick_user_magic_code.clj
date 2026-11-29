(ns sidekick.model.sidekick-user-magic-code
  (:require
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.sidekick-user :as sidekick-user-model]
   [sidekick.util.string :refer [rand-num-str]]
   [sidekick.util.exception :as ex])
  (:import
   (java.time Instant)
   (java.time.temporal ChronoUnit)
   (java.util Date UUID)))

(defn rand-code []
  (rand-num-str 6))

(defn create!
  ([params] (create! (aurora/conn-pool :write) params))
  ([conn {:keys [id code user-id]}]
   (sql/execute-one! conn
                     ["INSERT INTO sidekick_user_magic_codes (id, code, user_id) VALUES (?::uuid, ?, ?::uuid)"
                      id code user-id])))

(defn expired?
  ([magic-code] (expired? (Instant/now) magic-code))
  ([now {created-at :created_at}]
   (> (.between ChronoUnit/MINUTES (Date/.toInstant created-at) now) 10)))

(defn consume!
  ([params] (consume! (aurora/conn-pool :write) params))
  ([conn {:keys [email code] :as params}]
   (let [m (sql/execute-one! conn
                             ["DELETE FROM sidekick_user_magic_codes
                                 USING sidekick_users
                               WHERE
                                 sidekick_user_magic_codes.user_id = sidekick_users.id AND
                                 sidekick_user_magic_codes.code = ? AND
                                 sidekick_users.email = ?
                               RETURNING sidekick_user_magic_codes.*"
                              code email])]
     (ex/assert-record! m :sidekick-user-magic-code {:args [params]})
     (when (expired? m)
       (ex/throw-expiration-err! :sidekick-user-magic-code {:args [params]}))
     m)))

(comment
  (def u (sidekick-user-model/get-by-email {:email "stopa@instantdb.com"}))
  (def m (create! {:id (UUID/randomUUID)
                   :code (rand-code)
                   :user-id (:id u)}))

  (expired? (.plus (Instant/now) 1 ChronoUnit/MINUTES) m)
  (expired? (.plus (Instant/now) 25 ChronoUnit/MINUTES) m)
  (consume! {:email "stopa@instantdb.com"
             :code (:code m)}))
