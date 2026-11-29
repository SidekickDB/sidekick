import { loadConfig } from './loadConfig.ts';
// SidekickDB: stop when only an old-named config file exists.
import { findOldConfigFile, oldConfigFileError } from './oldConfigFiles.ts';

export type SidekickConfig = {
  apiURI?: string;
  dashURI?: string;
  apps?: Record<string, { id: string }>;
};

export async function readSidekickConfigFile() {
  const old = findOldConfigFile('config');
  if (old) throw oldConfigFileError(old.found, old.rename, 'config');
  return (
    await loadConfig<SidekickConfig>({
      sources: [
        {
          files: 'sidekick.config',
          extensions: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs', 'json'],
        },
      ],
      merge: false,
    })
  ).config;
}
