export default {
  title: "No Python starter in create-sidekick-app",
  resolve:
    "Keep create-sidekick-app without a Python base: none in src/projectBase.ts, no Python " +
    "handling in index.ts or backendConfig.ts, and no --python option or menu entry in cli.ts (see " +
    "removed-python-sdk). The Python docs page stays deleted (docs-brand). If upstream adds another starter " +
    "that installs a package SidekickDB does not release, add it to unavailableProjectBases.",
};
