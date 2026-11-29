import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readSidekickConfigFile: vi.fn(),
}));

vi.mock('../src/util/sidekickConfig.ts', () => ({
  readSidekickConfigFile: mocks.readSidekickConfigFile,
}));

import {
  getBaseUrl,
  getDashUrl,
  getOAuthCallbackUrl,
  getOptionalDashUrl,
  missingApiUrlMessage,
  missingDashUrlMessage,
} from '../src/lib/config.ts';

beforeEach(() => {
  vi.stubEnv('SIDEKICK_CLI_API_URI', undefined);
  vi.stubEnv('SIDEKICK_CLI_DASH_URI', undefined);
  vi.stubEnv('SIDEKICK_CLI_DEV', undefined);
  mocks.readSidekickConfigFile.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('dashboard URL configuration', () => {
  it('reads dashURI from sidekick.config.ts', async () => {
    mocks.readSidekickConfigFile.mockResolvedValue({
      dashURI: 'https://dash.sidekick.example',
    });

    await expect(Effect.runPromise(getDashUrl)).resolves.toBe(
      'https://dash.sidekick.example',
    );
  });

  it('prefers SIDEKICK_CLI_DASH_URI over sidekick.config.ts', async () => {
    vi.stubEnv('SIDEKICK_CLI_DASH_URI', 'https://dash.env.example');
    mocks.readSidekickConfigFile.mockResolvedValue({
      dashURI: 'https://dash.config.example',
    });

    await expect(Effect.runPromise(getDashUrl)).resolves.toBe(
      'https://dash.env.example',
    );
  });
});

describe('OAuth callback URL configuration', () => {
  it('uses the configured API URL', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', 'https://api.sidekick.example/');

    await expect(Effect.runPromise(getOAuthCallbackUrl)).resolves.toBe(
      'https://api.sidekick.example/runtime/oauth/callback',
    );
  });
});

describe('API URL configuration', () => {
  it('fails with a clear error when no API URL is configured', async () => {
    await expect(Effect.runPromise(getBaseUrl)).rejects.toThrow(
      missingApiUrlMessage,
    );
    expect(missingApiUrlMessage).toContain('SIDEKICK_CLI_API_URI');
    expect(missingApiUrlMessage).toContain('sidekick.config.ts');
  });

  it('treats a blank SIDEKICK_CLI_API_URI as unset', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', '   ');

    await expect(Effect.runPromise(getBaseUrl)).rejects.toThrow(
      missingApiUrlMessage,
    );
  });

  it('falls back to sidekick.config.ts when SIDEKICK_CLI_API_URI is blank', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', ' ');
    mocks.readSidekickConfigFile.mockResolvedValue({
      apiURI: 'https://api.config.example',
    });

    await expect(Effect.runPromise(getBaseUrl)).resolves.toBe(
      'https://api.config.example',
    );
  });

  it('uses SIDEKICK_CLI_API_URI unchanged', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', 'https://api.env.example/');

    await expect(Effect.runPromise(getBaseUrl)).resolves.toBe(
      'https://api.env.example/',
    );
  });

  it('reads apiURI from sidekick.config.ts', async () => {
    mocks.readSidekickConfigFile.mockResolvedValue({
      apiURI: 'https://api.config.example',
    });

    await expect(Effect.runPromise(getBaseUrl)).resolves.toBe(
      'https://api.config.example',
    );
  });

  it('uses the local server in CLI dev mode', async () => {
    vi.stubEnv('SIDEKICK_CLI_DEV', 'true');

    await expect(Effect.runPromise(getBaseUrl)).resolves.toBe(
      'http://localhost:8888',
    );
  });
});

describe('dashboard URL without configuration', () => {
  it('fails with a clear error when no dashboard URL is configured', async () => {
    await expect(Effect.runPromise(getDashUrl)).rejects.toThrow(
      missingDashUrlMessage,
    );
    expect(missingDashUrlMessage).toContain('SIDEKICK_CLI_DASH_URI');
  });

  it('treats a blank SIDEKICK_CLI_DASH_URI as unset', async () => {
    vi.stubEnv('SIDEKICK_CLI_DASH_URI', '   ');

    await expect(Effect.runPromise(getDashUrl)).rejects.toThrow(
      missingDashUrlMessage,
    );
  });

  it('returns none from getOptionalDashUrl', async () => {
    const dashUrl = await Effect.runPromise(getOptionalDashUrl);
    expect(dashUrl._tag).toBe('None');
  });

  it('uses the local dashboard in CLI dev mode', async () => {
    vi.stubEnv('SIDEKICK_CLI_DEV', 'true');

    await expect(Effect.runPromise(getDashUrl)).resolves.toBe(
      'http://localhost:3000',
    );
  });
});

describe('indexing job dashboard links', () => {
  it('reads dashURI from sidekick.config.ts', async () => {
    const { readDashOrigin } = await import('../src/old.js');
    mocks.readSidekickConfigFile.mockResolvedValue({
      dashURI: 'https://dash.config.example',
    });
    await expect(readDashOrigin()).resolves.toBe('https://dash.config.example');
  });

  it('returns null when no dashboard is configured', async () => {
    const { readDashOrigin } = await import('../src/old.js');
    await expect(readDashOrigin()).resolves.toBeNull();
  });
});
