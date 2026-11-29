import { afterEach, describe, expect, test, vi } from 'vitest';
import { createResumableStreamContext } from '../../src/index.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

// The prefix the variables had before the rename, spelled in two parts so
// that the rename leaves it alone.
const OLD = 'INSTANT' + '_';

describe('resumable stream server URL configuration', () => {
  test('throws and names the env var when no URL is configured', () => {
    vi.stubEnv('SIDEKICK_API_URI', '');
    expect(() =>
      createResumableStreamContext({ appId: 'app-id', adminToken: 'token' }),
    ).toThrow(
      "No SidekickDB server URL configured. Pass `apiURI` to createResumableStreamContext() or set the SIDEKICK_API_URI environment variable, for example apiURI: 'https://sidekick.example.com'. SidekickDB has no default server.",
    );
  });

  test('treats a blank SIDEKICK_API_URI as unset', () => {
    vi.stubEnv('SIDEKICK_API_URI', '   ');
    expect(() =>
      createResumableStreamContext({ appId: 'app-id', adminToken: 'token' }),
    ).toThrow('set the SIDEKICK_API_URI environment variable');
  });

  test('reads SIDEKICK_API_URI, not the old name', () => {
    vi.stubEnv('SIDEKICK_API_URI', 'https://sidekick.example.com');
    expect(() =>
      createResumableStreamContext({ appId: 'app-id', adminToken: 'token' }),
    ).not.toThrow();
    vi.stubEnv('SIDEKICK_API_URI', '');
    vi.stubEnv(`${OLD}API_URI`, 'https://sidekick.example.com');
    expect(() =>
      createResumableStreamContext({ appId: 'app-id', adminToken: 'token' }),
    ).toThrow('set the SIDEKICK_API_URI environment variable');
  });

  test('names the app id and admin token variables when they are missing', () => {
    for (const name of [
      'SIDEKICK_APP_ID',
      'NEXT_PUBLIC_SIDEKICK_APP_ID',
      'SIDEKICK_APP_ADMIN_TOKEN',
    ]) {
      vi.stubEnv(name, '');
    }
    vi.stubEnv(`${OLD}APP_ID`, 'old-app-id');
    expect(() => createResumableStreamContext({ waitUntil: null })).toThrow(
      'SIDEKICK_APP_ID or NEXT_PUBLIC_SIDEKICK_APP_ID',
    );
    vi.stubEnv('SIDEKICK_APP_ID', 'app-id');
    vi.stubEnv(`${OLD}APP_ADMIN_TOKEN`, 'old-token');
    expect(() => createResumableStreamContext({ waitUntil: null })).toThrow(
      'SIDEKICK_APP_ADMIN_TOKEN',
    );
  });
});
