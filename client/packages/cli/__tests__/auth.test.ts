import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const paths = vi.hoisted(() => ({ root: '' }));

vi.mock('env-paths', () => ({
  default: (name: string) => ({ config: `${paths.root}/${name}` }),
}));

import {
  readAuthToken,
  removeAuthToken,
  writeAuthToken,
} from '../src/auth/index.ts';

beforeEach(async () => {
  paths.root = await mkdtemp(join(tmpdir(), 'sidekick-cli-auth-'));
});

afterEach(async () => {
  await rm(paths.root, { recursive: true, force: true });
});

const writeLegacyAuthToken = async (
  configName: 'instantdb-prod' | 'instantdb-dev',
  authToken: string,
) => {
  const configDir = join(paths.root, configName);
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, 'a'), authToken);
};

describe('backend-scoped auth tokens', () => {
  it('treats equivalent backend URLs as the same credential scope', async () => {
    await writeAuthToken(
      'https://EXAMPLE.com:443/backend/?ignored=true',
      'auth-token',
    );

    expect(await readAuthToken('https://example.com/backend')).toBe(
      'auth-token',
    );
  });

  it('rejects non-HTTP URLs', async () => {
    await expect(readAuthToken('ftp://example.com')).rejects.toThrow(
      'SidekickDB API URI must use http:// or https://',
    );
  });

  it('stores and removes credentials independently by backend', async () => {
    const firstApiURI = 'https://api.example.com';
    const secondApiURI = 'https://sidekick.example.com';

    await writeAuthToken(firstApiURI, 'first-token');
    await writeAuthToken(secondApiURI, 'second-token');

    expect(await readAuthToken(firstApiURI)).toBe('first-token');
    expect(await readAuthToken(secondApiURI)).toBe('second-token');

    expect(await removeAuthToken(secondApiURI)).toBe(true);
    expect(await readAuthToken(secondApiURI)).toBeNull();
    expect(await readAuthToken(firstApiURI)).toBe('first-token');
  });

  it('does not read or overwrite a legacy token for a custom backend', async () => {
    await writeLegacyAuthToken('instantdb-prod', 'old-token');

    const apiURI = 'https://sidekick.example.com';
    expect(await readAuthToken(apiURI)).toBeNull();

    await writeAuthToken(apiURI, 'new-token');
    expect(
      await readFile(join(paths.root, 'instantdb-prod', 'a'), 'utf8'),
    ).toBe('old-token');
  });

  it('copies the legacy localhost token into scoped storage', async () => {
    const apiURI = 'http://localhost:8888';
    const legacyPath = join(paths.root, 'instantdb-dev', 'a');
    await writeLegacyAuthToken('instantdb-dev', 'local-token');

    expect(await readAuthToken(apiURI)).toBe('local-token');
    await unlink(legacyPath);
    expect(await readAuthToken(apiURI)).toBe('local-token');
  });

  it('keeps legacy clients logged in for localhost', async () => {
    await writeAuthToken('http://localhost:8888', 'local-token');

    expect(await readFile(join(paths.root, 'instantdb-dev', 'a'), 'utf8')).toBe(
      'local-token',
    );
  });

  it('logs out legacy and scoped credentials for the current backend', async () => {
    const apiURI = 'http://localhost:8888';
    await writeLegacyAuthToken('instantdb-dev', 'legacy-token');
    await writeAuthToken(apiURI, 'scoped-token');

    expect(await removeAuthToken(apiURI)).toBe(true);
    expect(await readAuthToken(apiURI)).toBeNull();
    expect(await removeAuthToken(apiURI)).toBe(false);
  });
});
