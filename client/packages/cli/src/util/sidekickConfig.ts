import { loadConfig } from './loadConfig.ts';

export type SidekickConfig = {
  apiURI?: string;
  dashURI?: string;
  apps?: Record<string, { id: string }>;
};

export async function readSidekickConfigFile() {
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
