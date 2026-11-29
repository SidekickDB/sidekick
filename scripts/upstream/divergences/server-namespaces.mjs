export default {
  title: "Server namespaces and Java package renamed to sidekick",
  resolve:
    "The normalizer renames upstream's instant.* namespaces, the Java package and the entry points to sidekick " +
    "(SERVER_NS_RULES in rename.mjs) and moves server/src/instant, server/test/instant and server/src/java/instant " +
    "to sidekick (PATH_RENAMES). A conflict on a moved file is resolved in the file at the new path; then git rm " +
    "the old path. Keep the Postgres settings instant.wal_msg_* and instant.allow_system_catalog_* and " +
    "java.time.Instant as they are. A new namespace directory goes into SERVER_NS_DIRS.",
};
