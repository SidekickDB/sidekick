// SidekickDB: the warning for old environment variable names
// (src/util/oldEnvNames.ts). Temporary, deleted with it.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type MockInstance,
  test,
  vi,
} from 'vitest';
import { loadEnv } from '../src/util/loadEnv.ts';
import { oldEnvNameWarnings } from '../src/util/oldEnvNames.ts';

// The prefix from before the rename, spelled in two parts so that the rename
// leaves it alone.
const OLD = 'INSTANT' + '_';

describe('oldEnvNameWarnings', () => {
  test('names each old variable and its SIDEKICK_ name, never the value', () => {
    const warnings = oldEnvNameWarnings({
      [`${OLD}CLI_API_URI`]: 'https://old.example',
      [`NEXT_PUBLIC_${OLD}APP_ID`]: 'secret-value',
      [`VITE_${OLD}APP_ID`]: 'secret-value',
      SIDEKICK_APP_ID: 'new',
    });
    expect(warnings).toEqual([
      `${OLD}CLI_API_URI is set but ignored; rename it to SIDEKICK_CLI_API_URI`,
      `NEXT_PUBLIC_${OLD}APP_ID is set but ignored; rename it to NEXT_PUBLIC_SIDEKICK_APP_ID`,
      `VITE_${OLD}APP_ID is set but ignored; rename it to VITE_SIDEKICK_APP_ID`,
    ]);
    expect(warnings.join('\n')).not.toMatch(/secret-value|old\.example/);
  });

  test('nothing for SIDEKICK_ names or names that only contain the letters', () => {
    expect(
      oldEnvNameWarnings({
        SIDEKICK_CLI_API_URI: 'https://new.example',
        [`MY_${OLD}X`]: '1',
        [`${OLD.slice(0, -1)}LY_X`]: '1',
        [OLD]: '1',
        PATH: '/bin',
      }),
    ).toEqual([]);
  });
});

describe('loadEnv', () => {
  let dir: string;
  let cwd: { mockRestore: () => void };
  let stderr: MockInstance<typeof process.stderr.write>;
  let stdout: MockInstance<typeof process.stdout.write>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sidekick-cli-old-env-'));
    cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    stdout = vi.spyOn(process.stdout, 'write');
    for (const name of Object.keys(process.env)) {
      if (name.includes(OLD)) vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    cwd.mockRestore();
    stderr.mockRestore();
    stdout.mockRestore();
    rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  const written = () => stderr.mock.calls.map((c) => String(c[0])).join('');

  test('warns on stderr for an old name in the environment and does not use it', () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', undefined);
    vi.stubEnv(`${OLD}CLI_API_URI`, 'https://old.example');
    loadEnv();
    expect(written()).toBe(
      `Warning: ${OLD}CLI_API_URI is set but ignored; rename it to SIDEKICK_CLI_API_URI\n`,
    );
    expect(process.env.SIDEKICK_CLI_API_URI).toBeUndefined();
    expect(stdout).not.toHaveBeenCalled();
  });

  test('warns once for an old name in .env and does not use it', () => {
    vi.stubEnv('SIDEKICK_APP_ID', undefined);
    // Stubbed so that unstubAllEnvs removes what the .env file sets.
    vi.stubEnv(`${OLD}APP_ID`, undefined);
    writeFileSync(join(dir, '.env'), `${OLD}APP_ID=secret-app\n`);
    loadEnv();
    expect(written()).toBe(
      `Warning: ${OLD}APP_ID is set but ignored; rename it to SIDEKICK_APP_ID\n`,
    );
    expect(written()).not.toContain('secret-app');
    expect(process.env.SIDEKICK_APP_ID).toBeUndefined();
  });

  test('says nothing when only SIDEKICK_ names are set', () => {
    writeFileSync(join(dir, '.env'), 'SIDEKICK_APP_ID=new-app\n');
    vi.stubEnv('SIDEKICK_APP_ID', undefined);
    loadEnv();
    expect(written()).toBe('');
  });
});
