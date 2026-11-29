import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getSchemaReadCandidates } from '../src/util/findConfigCandidates.ts';
import { loadEnv } from '../src/util/loadEnv.ts';

describe('environment variable names', () => {
  // The prefix from before the rename, spelled in two parts so that the
  // rename leaves it alone.
  const OLD = 'INSTANT' + '_';
  let dir: string;
  let cwd: { mockRestore: () => void };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sidekick-cli-env-'));
    cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  });

  afterEach(() => {
    cwd.mockRestore();
    rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  test('loading the env files copies no old name onto a new one', () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', undefined);
    vi.stubEnv('SIDEKICK_APP_ID', undefined);
    // Stubbed so that unstubAllEnvs removes what the .env file sets.
    vi.stubEnv(`${OLD}CLI_API_URI`, undefined);
    vi.stubEnv(`${OLD}APP_ID`, 'old-app');
    writeFileSync(join(dir, '.env'), `${OLD}CLI_API_URI=https://old.example\n`);
    loadEnv();
    expect(process.env[`${OLD}CLI_API_URI`]).toBe('https://old.example');
    expect(process.env.SIDEKICK_CLI_API_URI).toBeUndefined();
    expect(process.env.SIDEKICK_APP_ID).toBeUndefined();
  });

  test('the variable name from before the rename is not read', () => {
    // Spelled in two parts so that the rename leaves it alone.
    vi.stubEnv('INSTANT' + '_SCHEMA_FILE_PATH', 'db/sidekick.schema.ts');
    expect(getSchemaReadCandidates()[0].files).toBe('sidekick.schema');
  });
});
