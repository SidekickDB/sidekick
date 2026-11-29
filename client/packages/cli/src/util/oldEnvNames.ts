// SidekickDB: names the environment variables that still carry the prefix from
// before the rename to SIDEKICK_*. They are not read; this only says so, on
// stderr, and never prints a value. Temporary: delete this file and its call
// in loadEnv.ts once deployments run with only SIDEKICK_* names.

// Spelled in two parts so that the rename (ENV_RULE in
// scripts/upstream/rename.mjs) leaves it alone.
const OLD_PREFIX = 'INSTANT' + '_';

const OLD_NAME = new RegExp(
  '^((?:NEXT_PUBLIC|VITE|EXPO_PUBLIC|PUBLIC|NUXT_PUBLIC|BUN_PUBLIC)_)?' +
    OLD_PREFIX +
    '(?=.)',
);

export const oldEnvNameWarnings = (env: NodeJS.ProcessEnv): string[] =>
  Object.keys(env)
    .sort()
    .flatMap((name) => {
      const m = name.match(OLD_NAME);
      if (!m) return [];
      const renamed = (m[1] ?? '') + 'SIDEKICK_' + name.slice(m[0].length);
      return [`${name} is set but ignored; rename it to ${renamed}`];
    });

export const warnOldEnvNames = (env: NodeJS.ProcessEnv = process.env) => {
  for (const line of oldEnvNameWarnings(env)) {
    process.stderr.write(`Warning: ${line}\n`);
  }
};
