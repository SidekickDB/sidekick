(ns instant.jdbc.stored-isn-check
  "SidekickDB: refuses to start when the database stores ISNs above its
   current WAL position. That happens after a pg_dump/pg_restore into a new
   cluster that skipped the restore guide's step \"Move the database past the
   positions it already holds\": new writes would get ISNs that are already
   stored, and lose their history record and webhook without any error."
  (:require
   [instant.config :as config]
   [instant.jdbc.sql :as sql])
  (:import
   (org.postgresql.replication LogSequenceNumber)))

;; The same four tables as the guide's query in self-hosting/BACKUP.md, step 6,
;; and only ISNs with the server's slot number. Each table reads cheaply:
;; - history: the primary key of every partition starts with isn, so the
;;   range on isn is an index condition and the backward scan stops at the
;;   first row.
;; - webhook_events: the primary key is (webhook_id, isn, partition_bucket),
;;   so it reads the highest isn of each webhook (one index descent per
;;   webhook and partition). Its insert trigger only accepts events of a
;;   webhook in `webhooks`, so these are the only isns a new event can hit.
;; - app_backups, backup_jobs: one row per backup, no isn index.
(def max-stored-lsn-q
  "select greatest(
            (select (isn).lsn
               from history
              where isn >= row(?::int, '0/0'::pg_lsn)::isn
                and isn < row(?::int + 1, '0/0'::pg_lsn)::isn
              order by isn desc
              limit 1),
            (select max(e.lsn)
               from webhooks w
               cross join lateral (
                 select (isn).lsn as lsn
                   from webhook_events
                  where webhook_id = w.id
                    and isn >= row(?::int, '0/0'::pg_lsn)::isn
                    and isn < row(?::int + 1, '0/0'::pg_lsn)::isn
                  order by isn desc
                  limit 1) e),
            (select max((isn).lsn) from app_backups where (isn).slot_num = ?::int),
            (select max((isn).lsn) from backup_jobs where (isn).slot_num = ?::int)
          ) as stored_lsn,
          pg_current_wal_lsn() as current_lsn")

(defn read-positions
  "Returns the highest stored LSN with `slot-num` (nil when none is stored)
   and the current WAL position. One statement, so every row it sees was
   committed before it reads the position: a stored ISN is the end of a
   committed transaction that was decoded from flushed WAL, so it cannot be
   above a position read after it."
  [conn slot-num]
  (let [{:keys [stored_lsn current_lsn]}
        (sql/select-one ::read-positions
                        conn
                        (into [max-stored-lsn-q] (repeat 6 slot-num)))]
    {:stored-lsn stored_lsn
     :current-lsn current_lsn}))

(defn stored-ahead?
  "Strictly above: on an idle database the last stored ISN can equal the
   current position."
  [^LogSequenceNumber stored-lsn ^LogSequenceNumber current-lsn]
  (boolean (and stored-lsn (pos? (compare stored-lsn current-lsn)))))

(defn error-message [^LogSequenceNumber stored-lsn ^LogSequenceNumber current-lsn]
  (format (str "The database stores write positions above its current write-ahead log position "
               "(highest stored %s, current %s). The database was restored without the step "
               "\"Move the database past the positions it already holds\" "
               "(step 6 of self-hosting/BACKUP.md, step 4 of self-hosting/UPGRADE_DB.md). "
               "Starting would lose history records and webhooks of new writes. "
               "Stop the server, do that step, then start it again. If step 7 of BACKUP.md "
               "(step 5 of UPGRADE_DB.md) already ran, so that the step's query prints "
               "\"STOP: the database has replication slots\", or a server already ran on the "
               "restored database, follow \"If the server started without this step\" "
               "in self-hosting/BACKUP.md.")
          (.asString stored-lsn)
          (.asString current-lsn)))

(defn check! [conn]
  (let [{:keys [stored-lsn current-lsn]} (read-positions conn config/invalidator-slot-num)]
    (when (stored-ahead? stored-lsn current-lsn)
      (throw (ex-info (error-message stored-lsn current-lsn)
                      {:stored-lsn (.asString ^LogSequenceNumber stored-lsn)
                       :current-lsn (.asString ^LogSequenceNumber current-lsn)})))))
