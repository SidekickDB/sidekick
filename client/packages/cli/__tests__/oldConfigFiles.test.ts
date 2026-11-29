import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as NodeContext from '@effect/platform-node/NodeContext';
import { Effect, Layer, Logger } from 'effect';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
// The commands import their definitions from index.ts only for types; the
// real module parses the command line when it loads.
vi.mock('../src/index.ts', () => ({}));

import { printRedErrors } from '../src/layer.ts';
import { CurrentApp } from '../src/context/currentApp.ts';
import { GlobalOpts } from '../src/context/globalOpts.ts';
import { ProjectInfo } from '../src/context/projectInfo.ts';
import { SidekickHttpAuthed } from '../src/lib/http.ts';
import { initCommand } from '../src/commands/init.ts';
import { pullCommand } from '../src/commands/pull.ts';
import { pushCommand } from '../src/commands/push.ts';
import { readEmailConfig } from '../src/lib/email.ts';
import { readSidekickConfigFile } from '../src/util/sidekickConfig.ts';
import { findOldConfigFile } from '../src/util/oldConfigFiles.ts';

// SidekickDB: a project with config files under the names from before the
// rename stops with a message. The old prefix is spelled in two parts so that
// the rename leaves it alone.
const OLD = 'ins' + 'tant.';

let dir: string;
let cwd: { mockRestore: () => void };
let logs: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sidekick-cli-old-files-'));
  writeFileSync(join(dir, 'package.json'), '{"name":"old-files-test"}');
  mkdirSync(join(dir, 'src'));
  cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  vi.stubEnv('SIDEKICK_SCHEMA_FILE_PATH', undefined);
  vi.stubEnv('SIDEKICK_PERMS_FILE_PATH', undefined);
  vi.stubEnv('SIDEKICK_EMAIL_FILE_PATH', undefined);
  logs = [];
});

afterEach(() => {
  cwd.mockRestore();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const schemaFile = `import { i } from '@sidekickdb/core';
export default i.schema({ entities: {} });
`;
const permsFile = `export default {};\n`;

// No service is reached: the check runs before any request.
const services = Layer.mergeAll(
  Layer.succeed(CurrentApp, { appId: 'test-app', source: 'env' }),
  Layer.succeed(SidekickHttpAuthed, {} as any),
  Layer.succeed(GlobalOpts, { yes: true }),
  Layer.succeed(ProjectInfo, {
    pkgDir: '',
    projectType: 'node',
    sidekickModuleName: '@sidekickdb/core',
  }),
  NodeContext.layer,
  Logger.replace(
    Logger.defaultLogger,
    Logger.make(({ message }) => {
      logs.push(String(message));
    }),
  ),
);

/** Runs a command as the CLI does and returns the exit code it asks for. */
const runAsCli = async (effect: Effect.Effect<unknown, unknown, any>) => {
  let code: number | undefined;
  vi.spyOn(process, 'exit').mockImplementation(((c?: number) => {
    code = c;
  }) as any);
  await Effect.runPromise(
    effect.pipe(printRedErrors, Effect.provide(services)) as any,
  );
  return code;
};

const sidekickFiles = () =>
  [...readdirSync(dir), ...readdirSync(join(dir, 'src'))].filter((f) =>
    f.startsWith('sidekick.'),
  );

describe('old-named config files', () => {
  test.each([
    ['push', () => pushCommand(undefined, {} as any)],
    ['pull', () => pullCommand('all', {} as any)],
    ['init', () => initCommand({} as any)],
  ] as const)('%s stops and names both files', async (_name, command) => {
    writeFileSync(join(dir, 'src', `${OLD}schema.ts`), schemaFile);
    writeFileSync(join(dir, 'src', `${OLD}perms.ts`), permsFile);

    expect(await runAsCli(command())).toBe(1);
    expect(logs.join('\n')).toContain(
      `Found ${join('src', `${OLD}schema.ts`)}, which SidekickDB no longer reads. Rename it to ${join('src', 'sidekick.schema.ts')}`,
    );
    expect(sidekickFiles()).toEqual([]);
  });

  test('push perms names the perms file', async () => {
    writeFileSync(join(dir, `${OLD}perms.ts`), permsFile);
    expect(await runAsCli(pushCommand('perms', {} as any))).toBe(1);
    expect(logs.join('\n')).toContain(
      `Found ${OLD}perms.ts, which SidekickDB no longer reads. Rename it to sidekick.perms.ts`,
    );
  });

  test('a sidekick.* file next to an old one is used', async () => {
    writeFileSync(join(dir, 'src', `${OLD}schema.ts`), schemaFile);
    writeFileSync(join(dir, 'src', 'sidekick.schema.ts'), schemaFile);
    const exit = await Effect.runPromiseExit(
      initCommand({} as any).pipe(Effect.provide(services)) as any,
    );
    expect(JSON.stringify(exit)).not.toContain('OldConfigFileError');
  });

  test('an explicit path is used as given', async () => {
    writeFileSync(join(dir, 'src', `${OLD}schema.ts`), schemaFile);
    vi.stubEnv('SIDEKICK_SCHEMA_FILE_PATH', `src/${OLD}schema.ts`);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const exit = await Effect.runPromiseExit(
      pushCommand('schema', {} as any).pipe(Effect.provide(services)) as any,
    );
    expect(JSON.stringify(exit)).not.toContain('OldConfigFileError');
  });

  test('the email file', async () => {
    writeFileSync(join(dir, 'src', `${OLD}email.ts`), 'export default {};\n');
    const exit = await Effect.runPromiseExit(
      readEmailConfig().pipe(Effect.flip) as any,
    );
    expect(exit).toMatchObject({
      _tag: 'Success',
      value: { _tag: 'OldConfigFileError' },
    });
  });

  test('the config file', async () => {
    writeFileSync(join(dir, `${OLD}config.json`), '{}');
    await expect(readSidekickConfigFile()).rejects.toThrow(
      `Found ${OLD}config.json, which SidekickDB no longer reads. Rename it to sidekick.config.json.`,
    );
    writeFileSync(
      join(dir, 'sidekick.config.json'),
      '{"apiURI":"https://a.example"}',
    );
    expect(await readSidekickConfigFile()).toEqual({
      apiURI: 'https://a.example',
    });
  });

  test.each([
    ['push', () => pushCommand(undefined, {} as any)],
    ['pull', () => pullCommand('all', {} as any)],
  ] as const)(
    '%s checks every kind before any request or write',
    async (_name, command) => {
      // Half renamed: the schema has its new name, the perms do not. The
      // schema step would reach the (stubbed, empty) HTTP client first.
      writeFileSync(join(dir, 'src', 'sidekick.schema.ts'), schemaFile);
      writeFileSync(join(dir, 'src', `${OLD}perms.ts`), permsFile);

      expect(await runAsCli(command())).toBe(1);
      expect(logs.join('\n')).toContain(
        `Found ${join('src', `${OLD}perms.ts`)}, which SidekickDB no longer reads. Rename it to ${join('src', 'sidekick.perms.ts')} (and update the imports of it).`,
      );
      expect(sidekickFiles()).toEqual(['sidekick.schema.ts']);
    },
  );
});

describe('a schema from older @sidekickdb/* packages', () => {
  // The class name from before the rename, spelled in two parts so that the
  // rename leaves it alone.
  const OLD_CLASS = 'Ins' + 'tantSchemaDef';

  test('push stops and says to upgrade the packages', async () => {
    writeFileSync(
      join(dir, 'sidekick.schema.js'),
      `class ${OLD_CLASS} {}\nexport default new ${OLD_CLASS}();\n`,
    );
    expect(await runAsCli(pushCommand('schema', {} as any))).toBe(1);
    expect(logs.join('\n')).toContain(
      "Your project's @sidekickdb/* packages are older than this CLI. Upgrade the @sidekickdb/* packages to the same release as the CLI, then push again.",
    );
  });
});

describe('old-named config files in a parent directory', () => {
  // The loader searches the working directory and its parents; so does the
  // check.
  let app: string;

  beforeEach(() => {
    app = join(dir, 'app');
    mkdirSync(app);
    writeFileSync(join(app, 'package.json'), '{"name":"app"}');
    cwd.mockRestore();
    cwd = vi.spyOn(process, 'cwd').mockReturnValue(app);
  });

  test.each([
    ['push', () => pushCommand(undefined, {} as any)],
    ['pull', () => pullCommand('all', {} as any)],
    ['init', () => initCommand({} as any)],
  ] as const)(
    '%s stops on an old file above the app',
    async (_name, command) => {
      writeFileSync(join(dir, `${OLD}schema.ts`), schemaFile);
      writeFileSync(join(dir, `${OLD}perms.ts`), permsFile);

      expect(await runAsCli(command())).toBe(1);
      expect(logs.join('\n')).toContain(
        `Found ${join('..', `${OLD}schema.ts`)}, which SidekickDB no longer reads. Rename it to ${join('..', 'sidekick.schema.ts')}`,
      );
      expect(readdirSync(app)).toEqual(['package.json']);
    },
  );

  test('a sidekick.* file nearer than an old one is used', () => {
    writeFileSync(join(app, 'sidekick.schema.ts'), schemaFile);
    writeFileSync(join(dir, `${OLD}schema.ts`), schemaFile);
    expect(findOldConfigFile('schema')).toBeNull();
  });

  test('an old file nearer than a sidekick.* one is reported', () => {
    writeFileSync(join(app, `${OLD}schema.ts`), schemaFile);
    writeFileSync(join(dir, 'sidekick.schema.ts'), schemaFile);
    expect(findOldConfigFile('schema')).toEqual({
      found: `${OLD}schema.ts`,
      rename: 'sidekick.schema.ts',
    });
  });

  test('the config file above the app', async () => {
    writeFileSync(join(dir, `${OLD}config.ts`), 'export default {};\n');
    await expect(readSidekickConfigFile()).rejects.toThrow(
      `Found ${join('..', `${OLD}config.ts`)}, which SidekickDB no longer reads. Rename it to ${join('..', 'sidekick.config.ts')}.`,
    );
  });
});
