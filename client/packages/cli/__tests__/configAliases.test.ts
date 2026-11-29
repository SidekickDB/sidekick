import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  getEmailReadCandidates,
  getPermsReadCandidates,
  getSchemaReadCandidates,
  withSidekickFileNames,
} from '../src/util/findConfigCandidates.ts';
import { readInstantConfigFile } from '../src/util/instantConfig.ts';
import { loadEnv } from '../src/util/loadEnv.ts';

describe('sidekick.* config file names', () => {
  const transform = (code: string) => code;

  test('each instant.* candidate gets a sidekick.* one, listed first', () => {
    const candidates = [
      { files: 'instant.schema', extensions: ['ts'], transform },
      { files: 'src/lib/instant.schema', extensions: ['ts'], transform },
      { files: 'app/instant.schema', extensions: ['ts'], transform },
    ];
    expect(withSidekickFileNames(candidates).map((c) => c.files)).toEqual([
      'sidekick.schema',
      'src/lib/sidekick.schema',
      'app/sidekick.schema',
      'instant.schema',
      'src/lib/instant.schema',
      'app/instant.schema',
    ]);
  });

  test('only the file name changes', () => {
    const candidates = [
      { files: 'src/instant.app/instant.perms', transform },
      { files: 'my-instant.email', transform },
    ];
    expect(withSidekickFileNames(candidates).map((c) => c.files)).toEqual([
      'src/instant.app/sidekick.perms',
      'src/instant.app/instant.perms',
      'my-instant.email',
    ]);
  });

  describe('read candidates', () => {
    beforeEach(() => {
      vi.stubEnv('SIDEKICK_SCHEMA_FILE_PATH', undefined);
      vi.stubEnv('SIDEKICK_PERMS_FILE_PATH', undefined);
      vi.stubEnv('SIDEKICK_EMAIL_FILE_PATH', undefined);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    test.each([
      ['schema', getSchemaReadCandidates],
      ['perms', getPermsReadCandidates],
      ['email', () => getEmailReadCandidates()],
    ] as const)('%s: sidekick.* comes before instant.*', (kind, candidates) => {
      const files = candidates().map((c) => c.files);
      const firstLegacy = files.findIndex((f) => f.includes('instant.'));

      expect(files[0]).toBe(`sidekick.${kind}`);
      expect(files).toContain(`app/sidekick.${kind}`);
      expect(files).toContain(`instant.${kind}`);
      expect(files).toContain(`app/instant.${kind}`);
      expect(firstLegacy).toBeGreaterThan(0);
      expect(
        files.slice(firstLegacy).some((f) => f.includes('sidekick.')),
      ).toBe(false);
    });

    test('the variable name from before the rename is not read', () => {
      // Spelled in two parts so that the rename leaves it alone.
      vi.stubEnv('INSTANT' + '_SCHEMA_FILE_PATH', 'db/instant.schema.ts');
      expect(getSchemaReadCandidates()[0].files).toBe('sidekick.schema');
    });

    test('an explicit path is used as it is', () => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.stubEnv('SIDEKICK_SCHEMA_FILE_PATH', 'db/instant.schema.ts');
      expect(getSchemaReadCandidates().map((c) => c.files)).toEqual([
        'db/instant.schema.ts',
      ]);
    });
  });
});

describe('sidekick.config', () => {
  let dir: string;
  let cwd: { mockRestore: () => void };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sidekick-cli-config-'));
    writeFileSync(join(dir, 'package.json'), '{"name":"config-test"}');
    cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  });

  afterEach(() => {
    cwd.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });

  test('instant.config.json still works', async () => {
    writeFileSync(
      join(dir, 'instant.config.json'),
      JSON.stringify({ apiURI: 'https://old.example' }),
    );
    expect(await readInstantConfigFile()).toEqual({
      apiURI: 'https://old.example',
    });
  });

  test('sidekick.config.json is read', async () => {
    writeFileSync(
      join(dir, 'sidekick.config.json'),
      JSON.stringify({ apiURI: 'https://new.example' }),
    );
    expect(await readInstantConfigFile()).toEqual({
      apiURI: 'https://new.example',
    });
  });

  test('sidekick.config wins over instant.config', async () => {
    writeFileSync(
      join(dir, 'instant.config.json'),
      JSON.stringify({ apiURI: 'https://old.example' }),
    );
    writeFileSync(
      join(dir, 'sidekick.config.json'),
      JSON.stringify({ apiURI: 'https://new.example' }),
    );
    expect(await readInstantConfigFile()).toEqual({
      apiURI: 'https://new.example',
    });
  });
});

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
});
