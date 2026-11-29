export default {
  title: "SideQL rename of the query and transaction language names",
  resolve:
    "Upstream's names for the query and transaction languages and the example app are renamed " +
    "(UPSTREAM.md, \"SideQL rename\"); the normalizer renames upstream's side once a step's rules are in " +
    "rename.mjs. A spelling the rules miss is reported by scripts/brand/check-old-name.mjs: add a rule to " +
    "rename.mjs and normalize again; never add an entry to scripts/brand/derived-name-allowlist.txt. " +
    "The docs pages have no redirect from the old URLs: do not add one.",
};
