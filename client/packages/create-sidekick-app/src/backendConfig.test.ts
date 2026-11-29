import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { afterEach, describe, expect, it } from 'vitest';
import { applyBackendConfig, websocketURIFromAPIURI } from './backendConfig.js';
import {
  bundledProjectBases,
  projectBaseConfig,
  projectBases,
} from './projectBase.js';

const tempDirs: string[] = [];
const examplesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../examples',
);

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backend-config-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.removeSync(dir);
  }
});

describe('websocketURIFromAPIURI', () => {
  it.each([
    ['http://localhost:8888', 'ws://localhost:8888/runtime/session'],
    ['https://sidekick.example', 'wss://sidekick.example/runtime/session'],
    [
      'https://sidekick.example/backend/',
      'wss://sidekick.example/backend/runtime/session',
    ],
  ])('derives a websocket URI from %s', (apiURI, expected) => {
    expect(websocketURIFromAPIURI(apiURI)).toBe(expected);
  });

  it('rejects non-HTTP URIs', () => {
    expect(() => websocketURIFromAPIURI('ftp://sidekick.example')).toThrow(
      'SIDEKICK_CLI_API_URI must be a valid HTTP(S) URL',
    );
  });

  it('rejects malformed URIs', () => {
    expect(() => websocketURIFromAPIURI('sidekick.example')).toThrow(
      'SIDEKICK_CLI_API_URI must be a valid HTTP(S) URL',
    );
  });
});

describe('applyBackendConfig', () => {
  it('adds API and websocket URIs to a client init', () => {
    const dir = createTempDir();
    const filePath = path.join(dir, 'src/lib/db.ts');
    fs.outputFileSync(
      filePath,
      'export const db = init({\n  appId: "app-id",\n});\n',
    );

    applyBackendConfig('next-js-app-dir', dir, 'http://localhost:8888/');

    expect(fs.readFileSync(filePath, 'utf8')).toBe(
      'export const db = init({\n' +
        '  apiURI: "http://localhost:8888",\n' +
        '  websocketURI: "ws://localhost:8888/runtime/session",\n' +
        '  appId: "app-id",\n' +
        '});\n',
    );
    expect(fs.readFileSync(path.join(dir, 'sidekick.config.ts'), 'utf8')).toBe(
      `export default {
  apiURI: "http://localhost:8888",
};
`,
    );
  });

  it('adds the dashboard URI to the client and sidekick.config.ts', () => {
    const dir = createTempDir();
    const filePath = path.join(dir, 'src/lib/db.ts');
    fs.outputFileSync(filePath, 'export const db = init({\n});\n');

    applyBackendConfig(
      'next-js-app-dir',
      dir,
      'https://api.sidekick.example',
      'https://dash.sidekick.example',
    );

    expect(fs.readFileSync(filePath, 'utf8')).toBe(
      'export const db = init({\n' +
        '  apiURI: "https://api.sidekick.example",\n' +
        '  websocketURI: "wss://api.sidekick.example/runtime/session",\n' +
        '  devtool: {\n' +
        '    dashURI: "https://dash.sidekick.example",\n' +
        '  },\n' +
        '});\n',
    );
    expect(fs.readFileSync(path.join(dir, 'sidekick.config.ts'), 'utf8')).toBe(
      `export default {
  apiURI: "https://api.sidekick.example",
  dashURI: "https://dash.sidekick.example",
};
`,
    );
  });

  it('adds only the API URI to admin init', () => {
    const dir = createTempDir();
    const clientPath = path.join(dir, 'src/lib/db.ts');
    const adminPath = path.join(dir, 'src/lib/adminDb.ts');
    fs.outputFileSync(clientPath, 'export const db = init({\n});\n');
    fs.outputFileSync(adminPath, 'export const adminDb = init({\n});\n');

    applyBackendConfig(
      'tanstack-start',
      dir,
      'https://api.sidekick.example',
      'https://dash.sidekick.example',
    );

    const adminContents = fs.readFileSync(adminPath, 'utf8');
    expect(adminContents).toContain(
      'init({\n  apiURI: "https://api.sidekick.example",\n',
    );
    expect(adminContents).not.toContain('websocketURI');
    expect(adminContents).not.toContain('devtool');
  });

  it('does not update any files if a template cannot be configured', () => {
    const dir = createTempDir();
    const clientPath = path.join(dir, 'src/lib/db.ts');
    const adminPath = path.join(dir, 'src/lib/adminDb.ts');
    const clientContents = 'export const db = init({\n});\n';
    fs.outputFileSync(clientPath, clientContents);
    fs.outputFileSync(adminPath, 'export const adminDb = unknownInit({});\n');

    expect(() =>
      applyBackendConfig('tanstack-start', dir, 'https://sidekick.example'),
    ).toThrow('Could not find init({ in scaffolded database file');
    expect(fs.readFileSync(clientPath, 'utf8')).toBe(clientContents);
    expect(fs.pathExistsSync(path.join(dir, 'sidekick.config.ts'))).toBe(false);
  });
});

describe('project base backend config', () => {
  // SidekickDB: these starters depend on upstream's hosted services.
  it.each(['vercel-ai-sdk'] as const)('does not offer or bundle %s', (base) => {
    expect(projectBases).not.toContain(base);
    expect(bundledProjectBases).not.toContain(base);
    expect(projectBaseConfig[base]).toBeDefined();
  });

  // SidekickDB: a base that is offered but not bundled would be downloaded
  // at run time. This fails when an upstream merge adds one.
  it('bundles every base it offers', () => {
    expect(bundledProjectBases).toEqual(projectBases);
  });

  it.each(projectBases)('%s matches its example template', (base) => {
    for (const file of projectBaseConfig[base].backendConfigFiles) {
      const contents = fs.readFileSync(
        path.join(examplesDir, base, file.path),
        'utf8',
      );
      expect(contents).toContain(`${file.initializer}({`);
    }
  });
});
