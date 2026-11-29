export default {
  title: "SQL objects and Postgres settings renamed to sidekick",
  resolve:
    "The normalizer renames upstream's instant_* table, type and namespace names, the instant.wal_msg_* and " +
    "instant.allow_system_catalog_* settings and the stack defaults (SQL_RULES and STACK_RULES in rename.mjs), " +
    "and moves the model files named after a table (PATH_RENAMES). Migrations up to 126 keep the old names. " +
    "Renumber an upstream migration whose version SidekickDB already uses (check.mjs reports it) to follow " +
    "the highest version on main.",
};
