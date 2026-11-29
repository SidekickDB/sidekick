export default {
  title:
    "Configuration names: SIDEKICK_* variables without an INSTANT_* fallback",
  resolve:
    "Environment variables are SIDEKICK_* only (no INSTANT_* fallback); the env-var rule in rename.mjs renames " +
    "upstream's side, so a variable needs nothing. Server: SidekickDB's own settings read through env/getenv " +
    "(sidekick.util.env), upstream's through System/getenv. A variable upstream adds to the compose files is passed " +
    "as SIDEKICK_X: ${SIDEKICK_X:-default}; one added to swarm.yml also goes into STACK_VARS in deploy-swarm.sh. " +
    "CLI: keep withSidekickFileNames in findConfigCandidates.ts and the sidekick.config source in instantConfig.ts; " +
    "a new instant.* file kind must be added to LEGACY_CONFIG_FILE. Take upstream's other changes.",
};
