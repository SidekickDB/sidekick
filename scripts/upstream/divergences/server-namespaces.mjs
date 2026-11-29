export default {
  title: "Server namespaces and Java package renamed to sidekick",
  resolve:
    "The normalizer renames upstream's instant.* namespaces, the Java package and the entry points to sidekick " +
    "(SERVER_NS_RULES in rename.mjs) and moves server/src/instant, server/test/instant and server/src/java/instant " +
    "to sidekick (PATH_RENAMES). A conflict on a moved file is resolved in the file at the new path; then git rm " +
    "the old path. Keep java.time.Instant as it is; the Postgres settings and the namespaces named after a SQL " +
    "table go with the SQL names (sql-names). A new namespace directory goes into SERVER_NS_DIRS; a new Postgres setting prefix into PG_SETTINGS. " +
    "Keep get_a_db.clj, the debug-uri endpoint and hint, and upstream's hosted defaults removed (git rm on a modify/delete conflict); keep SidekickDB's server prose.",
};
