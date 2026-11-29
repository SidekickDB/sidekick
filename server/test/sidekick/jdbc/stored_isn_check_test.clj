(ns sidekick.jdbc.stored-isn-check-test
  "SidekickDB: the start-up check for stored ISNs above the WAL position."
  (:require
   [clojure.string :as string]
   [clojure.test :refer [deftest is testing]]
   [sidekick.config :as config]
   [sidekick.fixtures :refer [with-empty-app]]
   [sidekick.isn :as isn]
   [sidekick.jdbc.aurora :as aurora]
   [sidekick.jdbc.sql :as sql]
   [sidekick.jdbc.stored-isn-check :as check]
   [sidekick.jdbc.wal :as wal]
   [next.jdbc :as jdbc])
  (:import
   (org.postgresql.replication LogSequenceNumber)))

(defn- lsn ^LogSequenceNumber [^long n]
  (LogSequenceNumber/valueOf n))

(deftest stored-ahead-is-strictly-above
  (is (not (check/stored-ahead? nil (lsn 100))) "empty database")
  (is (not (check/stored-ahead? (lsn 99) (lsn 100))))
  (is (not (check/stored-ahead? (lsn 100) (lsn 100))) "idle database")
  (is (check/stored-ahead? (lsn 101) (lsn 100))))

(deftest error-message-names-the-guide-steps-and-both-positions
  (let [msg (check/error-message (LogSequenceNumber/valueOf "0/3000000")
                                 (LogSequenceNumber/valueOf "0/1A2B3C4"))]
    (is (string/includes? msg "\"Move the database past the positions it already holds\""))
    (is (string/includes? msg "step 6 of self-hosting/BACKUP.md"))
    (is (string/includes? msg "step 4 of self-hosting/UPGRADE_DB.md"))
    (is (string/includes? msg "Stop the server"))
    (is (string/includes? msg "If its query prints"))
    (is (string/includes? msg "(step 7 of BACKUP.md, step 5 of UPGRADE_DB.md, already ran)"))
    (is (string/includes? msg "\"STOP: the database has replication slots\""))
    (is (string/includes? msg "\"If the server started without this step\""))
    (is (string/includes? msg "highest stored 0/3000000"))
    (is (string/includes? msg "current 0/1A2B3C4"))))

(deftest check-passes-on-a-database-that-was-not-restored
  (is (nil? (check/check! (aurora/conn-pool :read)))))

(defn- insert-history! [conn app-id isn]
  (sql/do-execute! conn ["insert into history (isn, app_id, topics, storage, partition_bucket)
                          values (?, ?, 0, 'pg', 0)"
                         isn app-id]))

(defn- insert-webhook-event! [conn app-id isn]
  (let [webhook-id (random-uuid)]
    (sql/do-execute! conn ["insert into webhooks (id, app_id, topics, actions, sink)
                            values (?, ?, 0, '{create}', '{\"url\": \"https://example.com\"}')"
                           webhook-id app-id])
    (sql/do-execute! conn ["insert into webhook_events (webhook_id, isn, app_id, status, partition_bucket)
                            values (?, ?, ?, 'pending', 0)"
                           webhook-id isn app-id])))

(defn- refused? [conn]
  (try
    (check/check! conn)
    false
    (catch clojure.lang.ExceptionInfo e
      (string/includes? (ex-message e) "Move the database past the positions it already holds"))))

(deftest check-refuses-stored-isns-above-the-wal-position
  (with-empty-app
    (fn [{app-id :id}]
      (let [slot-num config/invalidator-slot-num
            ahead (fn [conn]
                    (lsn (+ (.asLong ^LogSequenceNumber (wal/get-current-wal-lsn conn))
                            (* 1024 1024 1024))))]
        (testing "other slot numbers are not compared"
          (jdbc/with-transaction [conn (aurora/conn-pool :write) {:rollback-only true}]
            (insert-history! conn app-id (isn/->ISN (dec slot-num) (ahead conn)))
            (insert-history! conn app-id (isn/->ISN (inc slot-num) (ahead conn)))
            (insert-webhook-event! conn app-id (isn/->ISN (inc slot-num) (ahead conn)))
            (is (not (refused? conn)))))
        (testing "a stored position at the current one is accepted"
          (jdbc/with-transaction [conn (aurora/conn-pool :write) {:rollback-only true}]
            (insert-history! conn app-id (isn/->ISN slot-num (wal/get-current-wal-lsn conn)))
            (is (not (refused? conn)))))
        (testing "history"
          (jdbc/with-transaction [conn (aurora/conn-pool :write) {:rollback-only true}]
            (insert-history! conn app-id (isn/->ISN slot-num (ahead conn)))
            (is (refused? conn))))
        (testing "webhook_events"
          (jdbc/with-transaction [conn (aurora/conn-pool :write) {:rollback-only true}]
            (insert-webhook-event! conn app-id (isn/->ISN slot-num (ahead conn)))
            (is (refused? conn))))))))

;; The test tables are small, so the planner is told to avoid sequential scans
;; and sorts: the plan must then read the top of the isn range from each
;; partition's index, backwards, under a Limit (a Merge Append over the
;; partitions keeps the order), which costs the same on a large table.
(deftest history-and-webhook-events-are-read-through-their-indexes
  (jdbc/with-transaction [conn (aurora/conn-pool :write) {:rollback-only true}]
    (sql/do-execute! conn ["set local enable_seqscan = off"])
    (sql/do-execute! conn ["set local enable_sort = off"])
    (let [plan (->> (sql/select-arrays ::explain
                                       conn
                                       (into [(str "explain " check/max-stored-lsn-q)]
                                             (repeat 6 config/invalidator-slot-num)))
                    rest
                    (map first)
                    (string/join "\n"))]
      (is (not (re-find #"Seq Scan on (history|webhook_events)" plan)) plan)
      (is (not (re-find #"(?m)^\s*(->\s+)?(Incremental )?Sort\s+\(" plan)) plan)
      (is (re-find #"Limit" plan) plan)
      (is (re-find #"Index (Only )?Scan Backward using \S+ on history_\d+" plan) plan)
      (is (re-find #"Index (Only )?Scan Backward using \S+ on webhook_events_\d+" plan) plan)
      (is (re-find #"Index Cond: \(\(isn >= " plan) plan)
      (is (re-find #"Index Cond: \(\(webhook_id = w\.id\) AND \(isn >= " plan) plan))))
