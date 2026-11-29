import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { afterEach, describe, expect, it } from 'vitest';
import { projectBases } from '../projectBase.js';
import { getRules, getSchema } from './appConfig.js';

const examplesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../examples',
);

// The file name prefix from before the rename, spelled in two parts so that
// the rename leaves it alone.
const OLD = 'instant' + '.';
const OLD_FILE = new RegExp(
  `^${OLD.replace('.', '\\.')}(schema|perms|config|email)\\.`,
);

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.removeSync(dir);
});

const schemaFile = `import { i } from '@sidekickdb/core';
const _schema = i.schema({
  entities: { todos: i.entity({ text: i.string() }) },
});
export default _schema;
`;

const permsFile = `const rules = {
  todos: { allow: { view: 'true' } },
} satisfies Record<string, unknown>;
export default rules;
`;

describe('starter config files', () => {
  it.each(projectBases)('%s has sidekick.* files and no old ones', (base) => {
    const dir = path.join(examplesDir, base);
    const files = fs
      .readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => !f.includes('node_modules'));
    expect(files.some((f) => OLD_FILE.test(path.basename(f)))).toBe(false);
    expect(getSchema(dir)).not.toBeNull();
    expect(getRules(dir)).not.toBeNull();
  });
});

describe('getSchema and getRules', () => {
  const createProject = (names: { schema: string; perms: string }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-config-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', names.schema), schemaFile);
    fs.writeFileSync(path.join(dir, 'src', names.perms), permsFile);
    return dir;
  };

  it('read sidekick.schema.ts and sidekick.perms.ts', () => {
    const dir = createProject({
      schema: 'sidekick.schema.ts',
      perms: 'sidekick.perms.ts',
    });
    expect(Object.keys(getSchema(dir)!.entities)).toContain('todos');
    expect(getRules(dir)!.code).toEqual({
      todos: { allow: { view: 'true' } },
    });
  });

  it('do not read files under the old names', () => {
    const dir = createProject({
      schema: `${OLD}schema.ts`,
      perms: `${OLD}perms.ts`,
    });
    expect(getSchema(dir)).toBeNull();
    expect(getRules(dir)).toBeNull();
  });
});
