import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { afterEach, describe, expect, it } from 'vitest';
import { applyBackendConfig, websocketURIFromAPIURI } from './backendConfig.js';
import { applyEnvFile } from './env.js';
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
      `const config = {
  apiURI: "http://localhost:8888",
};

export default config;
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
      `const config = {
  apiURI: "https://api.sidekick.example",
  dashURI: "https://dash.sidekick.example",
};

export default config;
`,
    );
  });

  // SidekickDB: see quoteStyle in backendConfig.ts.
  it('uses single quotes in a file whose imports use them', () => {
    const dir = createTempDir();
    const filePath = path.join(dir, 'src/lib/db.ts');
    fs.outputFileSync(
      filePath,
      "import { init } from '@sidekickdb/react';\n\n" +
        "export const db = init({\n  appId: 'app-id',\n});\n",
    );

    applyBackendConfig(
      'next-js-app-dir',
      dir,
      "https://api.sidekick.example/it's",
      'https://dash.sidekick.example',
    );

    expect(fs.readFileSync(filePath, 'utf8')).toBe(
      "import { init } from '@sidekickdb/react';\n\n" +
        'export const db = init({\n' +
        "  apiURI: 'https://api.sidekick.example/it\\'s',\n" +
        "  websocketURI: 'wss://api.sidekick.example/it\\'s/runtime/session',\n" +
        '  devtool: {\n' +
        "    dashURI: 'https://dash.sidekick.example',\n" +
        '  },\n' +
        "  appId: 'app-id',\n" +
        '});\n',
    );
    expect(fs.readFileSync(path.join(dir, 'sidekick.config.ts'), 'utf8')).toBe(
      `const config = {
  apiURI: 'https://api.sidekick.example/it\\'s',
  dashURI: 'https://dash.sidekick.example',
};

export default config;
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
  // SidekickDB: the starter and its preview read the server URL from
  // NEXT_PUBLIC_SIDEKICK_API_URI, so the scaffold sets that variable instead
  // of adding a second apiURI to its files.
  it('offers vercel-ai-sdk with one server URL in .env', () => {
    expect(projectBases).toContain('vercel-ai-sdk');
    expect(bundledProjectBases).toContain('vercel-ai-sdk');

    const dir = createTempDir();
    for (const file of projectBaseConfig['vercel-ai-sdk'].backendConfigFiles) {
      fs.copySync(
        path.join(examplesDir, 'vercel-ai-sdk', file.path),
        path.join(dir, file.path),
      );
    }

    applyBackendConfig(
      'vercel-ai-sdk',
      dir,
      'http://localhost:8888/',
      'http://localhost:3000',
    );
    applyEnvFile('vercel-ai-sdk', dir, 'app-id', 'admin-token');

    const clientContents = fs.readFileSync(
      path.join(dir, 'src/lib/db.ts'),
      'utf8',
    );
    const adminContents = fs.readFileSync(
      path.join(dir, 'src/lib/adminDb.ts'),
      'utf8',
    );
    for (const contents of [clientContents, adminContents]) {
      expect(contents.match(/apiURI:/g)).toHaveLength(1);
      expect(contents).toContain(
        'apiURI: process.env.NEXT_PUBLIC_SIDEKICK_API_URI,',
      );
      expect(contents).not.toContain('websocketURI');
    }
    expect(clientContents).toContain("dashURI: 'http://localhost:3000'");
    expect(fs.readFileSync(path.join(dir, 'sidekick.config.ts'), 'utf8')).toBe(
      `const config = {
  apiURI: 'http://localhost:8888',
  dashURI: 'http://localhost:3000',
};

export default config;
`,
    );
    expect(fs.readFileSync(path.join(dir, '.env'), 'utf8')).toBe(
      'NEXT_PUBLIC_SIDEKICK_API_URI=http://localhost:8888\n' +
        'NEXT_PUBLIC_SIDEKICK_APP_ID=app-id\n' +
        'SIDEKICK_APP_ADMIN_TOKEN=admin-token',
    );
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
