import dotenvFlow from 'dotenv-flow';
import { warnOldEnvNames } from './oldEnvNames.ts';

export const loadEnv = () => {
  const envIndex = process.argv.indexOf('--env');
  const envFile = envIndex !== -1 ? process.argv[envIndex + 1] : undefined;

  dotenvFlow.config({
    silent: true,
    files: envFile ? [envFile] : undefined,
  });
  // SidekickDB: temporary, see oldEnvNames.ts.
  warnOldEnvNames();
};
