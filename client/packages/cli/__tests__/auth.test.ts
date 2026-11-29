import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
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
    const cloudApiURI = 'https://api.example.com';
    const selfHostedApiURI = 'https://sidekick.example.com';

    await writeAuthToken(cloudApiURI, 'cloud-token');
    await writeAuthToken(selfHostedApiURI, 'self-hosted-token');

    expect(await readAuthToken(cloudApiURI)).toBe('cloud-token');
    expect(await readAuthToken(selfHostedApiURI)).toBe('self-hosted-token');

    expect(await removeAuthToken(selfHostedApiURI)).toBe(true);
    expect(await readAuthToken(selfHostedApiURI)).toBeNull();
    expect(await readAuthToken(cloudApiURI)).toBe('cloud-token');
  });

  // SidekickDB: tokens live in the sidekick directory, one file per
  // backend, and no older location is read.
  it('stores the token in the sidekick config directory', async () => {
    const apiURI = 'http://localhost:8888';
    await writeAuthToken(apiURI, 'local-token');

    const dir = join(paths.root, 'sidekick', 'auth');
    const [file] = await readdir(dir);
    expect(await readFile(join(dir, file), 'utf8')).toBe('local-token');
    expect(await readdir(paths.root)).toEqual(['sidekick']);

    expect(await removeAuthToken(apiURI)).toBe(true);
    expect(await readAuthToken(apiURI)).toBeNull();
    expect(await removeAuthToken(apiURI)).toBe(false);
  });
});
