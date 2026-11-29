(ns sidekick.seed-users-test
  "SidekickDB: migration 128 moves the seeded users' addresses to
   sidekick.invalid, and the server finds those users by id."
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [next.jdbc :as next-jdbc]
   [sidekick.config :as config]
   [sidekick.dash.ephemeral-app :as ephemeral-app]
   [sidekick.fixtures :refer [with-user]]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.model.app :as app-model]
   [sidekick.model.sidekick-user-refresh-token :as refresh-token-model]
   [sidekick.util.test :refer [perm-err?]]
   [tasks])
  (:import
   (java.time Instant)))

(def seeded
  {#uuid "e1111111-1111-1111-1111-111111111ca7" "system-catalog-user@sidekick.invalid"
   #uuid "f487bef2-59f7-4176-9ad2-9f05c0c5db26" "testuser@sidekick.invalid"
   #uuid "dda67f26-6962-479e-b476-60e4b6963b74" "ephemeral-apps-dev@sidekick.invalid"
   #uuid "ee25bd4e-b968-4c1c-bde4-df046ef0dade" "ephemeral-apps@sidekick.invalid"
   #uuid "6f0f64c9-207f-4b35-aec7-82739dcde58e" "homepage-app@sidekick.invalid"
   #uuid "9bacaf3d-0c7d-46e6-bb1b-4b9fdb9c5b61" "getadb-apps@sidekick.invalid"})

(defn- migration [direction]
  (slurp (str "resources/migrations/128_sidekick_seed_user_emails." direction ".sql")))

(defn- emails [conn ids]
  (->> (sql/select conn ["SELECT id, email FROM sidekick_users WHERE id = ANY(?::uuid[])"
                         (with-meta (vec ids) {:pgtype "uuid[]"})])
       (map (juxt :id :email))
       (into {})))

(deftest seeded-users-have-reserved-addresses
  (is (= seeded (emails (aurora/conn-pool :read) (keys seeded)))))

(deftest migration-128-down-and-up
  (next-jdbc/with-transaction [conn (aurora/conn-pool :write) {:rollback-only true}]
    (next-jdbc/execute! conn [(migration "down")])
    (let [old (emails conn (keys seeded))
          moved-id #uuid "9bacaf3d-0c7d-46e6-bb1b-4b9fdb9c5b61"
          other-id (random-uuid)]
      (testing "down sets the earlier addresses back on the same ids"
        (is (= (set (keys seeded)) (set (keys old))))
        (is (not-any? #(string/ends-with? % "@sidekick.invalid") (vals old))))
      ;; One seeded row under another address, and its earlier address
      ;; under another id: up leaves both alone.
      (sql/execute! conn ["UPDATE sidekick_users SET email = 'moved@example.com' WHERE id = ?::uuid" moved-id])
      (sql/execute! conn ["INSERT INTO sidekick_users (id, email) VALUES (?::uuid, ?)" other-id (old moved-id)])
      (next-jdbc/execute! conn [(migration "up")])
      (testing "up renames the rows whose id and address are both the seeded ones"
        (is (= (assoc seeded moved-id "moved@example.com")
               (emails conn (keys seeded))))
        (is (= {other-id (old moved-id)} (emails conn [other-id])))))))

(deftest seeded-users-cannot-sign-in-to-the-dashboard
  (let [ids (vec (keys seeded))
        flagged (fn []
                  (set (map :user_id
                            (sql/select (aurora/conn-pool :read)
                                        ["SELECT user_id FROM user_flags
                                           WHERE flag_name = 'dashboard-login-disabled'
                                             AND user_id = ANY(?::uuid[])"
                                         (with-meta ids {:pgtype "uuid[]"})]))))
        before (flagged)]
    (try
      (with-redefs [config/superuser-email (constantly nil)]
        (#'tasks/disable-self-hosted-bundled-user-logins!))
      (is (= (set ids) (flagged)))
      (doseq [id ids]
        (is (perm-err? (refresh-token-model/create! {:id (random-uuid) :user-id id})) id))
      (finally
        (sql/execute! (aurora/conn-pool :write)
                      ["DELETE FROM user_flags
                         WHERE flag_name = 'dashboard-login-disabled'
                           AND user_id = ANY(?::uuid[])
                           AND NOT (user_id = ANY(?::uuid[]))"
                       (with-meta ids {:pgtype "uuid[]"})
                       (with-meta (vec before) {:pgtype "uuid[]"})])))))

(deftest superuser-keeps-dashboard-login
  (with-user
    (fn [user]
      (with-redefs-fn {#'config/superuser-email (constantly (:email user))
                       #'tasks/self-hosted-bundled-user-ids [(:id user)]}
        #'tasks/disable-self-hosted-bundled-user-logins!)
      (is (nil? (sql/select-one (aurora/conn-pool :read)
                                ["SELECT 1 FROM user_flags
                                   WHERE user_id = ?::uuid
                                     AND flag_name = 'dashboard-login-disabled'"
                                 (:id user)]))))))

(deftest temporary-apps-are-owned-by-the-seeded-creator
  (is (= (:id @ephemeral-app/ephemeral-creator) ephemeral-app/ephemeral-creator-id))
  (is (contains? seeded ephemeral-app/ephemeral-creator-id))
  (let [app (ephemeral-app/create! {:title "seed-users-test"})]
    (try
      (is (= ephemeral-app/ephemeral-creator-id (:creator_id app)))
      (testing "the sweeper's query finds it under the creator"
        (is (some #{(:id app)}
                  (app-model/get-app-ids-created-before
                   {:creator-id (:id @ephemeral-app/ephemeral-creator)
                    :created-before (.plusSeconds (Instant/now) 60)}))))
      (finally
        (app-model/delete-immediately-by-id! {:id (:id app)})))))
