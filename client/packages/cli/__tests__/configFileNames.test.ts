import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { getInstantModuleName } from '../src/context/projectInfo.ts';
import {
  getEmailPathToWrite,
  getEmailReadCandidates,
  getPermsPathToWrite,
  getPermsReadCandidates,
  getSchemaPathToWrite,
  getSchemaReadCandidates,
} from '../src/util/findConfigCandidates.ts';
import { readInstantConfigFile } from '../src/util/instantConfig.ts';
import { readLocalPermsFile } from '../src/old.js';

// The file name prefix and the package scope from before the rename, spelled
// in two parts so that the rename leaves them alone.
const OLD = 'instant' + '.';
const OLD_SCOPE = '@instant' + 'db/';

let dir: string;
let cwd: { mockRestore: () => void };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sidekick-cli-files-'));
  writeFileSync(join(dir, 'package.json'), '{"name":"files-test"}');
  cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.stubEnv('SIDEKICK_SCHEMA_FILE_PATH', undefined);
  vi.stubEnv('SIDEKICK_PERMS_FILE_PATH', undefined);
  vi.stubEnv('SIDEKICK_EMAIL_FILE_PATH', undefined);
  vi.stubEnv('INSTANT_SCHEMA_FILE_PATH', undefined);
  vi.stubEnv('INSTANT_PERMS_FILE_PATH', undefined);
  vi.stubEnv('INSTANT_EMAIL_FILE_PATH', undefined);
});

afterEach(() => {
  cwd.mockRestore();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('sidekick.* file names', () => {
  test.each([
    ['schema', getSchemaReadCandidates],
    ['perms', getPermsReadCandidates],
    ['email', () => getEmailReadCandidates()],
  ] as const)('%s: only sidekick.* files are read', (kind, candidates) => {
    mkdirSync(join(dir, 'src', 'lib'), { recursive: true });
    mkdirSync(join(dir, 'lib'));
    const files = candidates().map((c) => c.files);

    expect(files[0]).toBe(`sidekick.${kind}`);
    expect(files).toContain(join('src', 'lib', `sidekick.${kind}`));
    expect(files).toContain(join('lib', `sidekick.${kind}`));
    expect(files).toContain(`app/sidekick.${kind}`);
    expect(files.every((f) => f.endsWith(`sidekick.${kind}`))).toBe(true);
    expect(files.some((f) => f.includes(OLD))).toBe(false);
  });

  test('new files get sidekick.* names', () => {
    expect(getSchemaPathToWrite()).toBe('sidekick.schema.ts');
    expect(getPermsPathToWrite()).toBe('sidekick.perms.ts');
    expect(getEmailPathToWrite()).toBe('sidekick.email.ts');

    mkdirSync(join(dir, 'src'));
    expect(getSchemaPathToWrite()).toBe(join('src', 'sidekick.schema.ts'));
    expect(getPermsPathToWrite()).toBe(join('src', 'sidekick.perms.ts'));
    expect(getEmailPathToWrite()).toBe(join('src', 'sidekick.email.ts'));
  });

  test('a perms file under the old name is not read', async () => {
    const perms = 'export default { todos: { allow: { view: "true" } } };\n';
    writeFileSync(join(dir, `${OLD}perms.js`), perms);
    expect(await readLocalPermsFile()).toBeUndefined();

    writeFileSync(join(dir, 'sidekick.perms.js'), perms);
    expect(await readLocalPermsFile()).toEqual({
      path: 'sidekick.perms.js',
      perms: { todos: { allow: { view: 'true' } } },
    });
  });
});

describe('sidekick.config', () => {
  test('sidekick.config.json is read', async () => {
    writeFileSync(
      join(dir, 'sidekick.config.json'),
      JSON.stringify({ apiURI: 'https://new.example' }),
    );
    expect(await readInstantConfigFile()).toEqual({
      apiURI: 'https://new.example',
    });
  });

  test('a config file under the old name is not read', async () => {
    writeFileSync(
      join(dir, `${OLD}config.json`),
      JSON.stringify({ apiURI: 'https://old.example' }),
    );
    expect(await readInstantConfigFile()).toBeUndefined();
  });
});

describe('SDK detection', () => {
  test('a project on @sidekickdb/* resolves to it', () => {
    expect(
      getInstantModuleName({ dependencies: { '@sidekickdb/core': '^2.0.0' } }),
    ).toBe('@sidekickdb/core');
  });

  test('packages under the old scope are not detected', () => {
    expect(
      getInstantModuleName({
        dependencies: { [`${OLD_SCOPE}react`]: '^0.22.0' },
        devDependencies: { [`${OLD_SCOPE}admin`]: '*' },
      }),
    ).toBeUndefined();
  });
});
