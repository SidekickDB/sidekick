import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('SidekickDB origins', () => {
  it('uses the configured self-hosted API and dashboard', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', 'https://api.sidekick.example');
    vi.stubEnv('SIDEKICK_CLI_DASH_URI', 'https://dash.sidekick.example');

    const { sidekickBackendOrigin, sidekickDashOrigin } = await import(
      './fetch.js'
    );

    expect(sidekickBackendOrigin).toBe('https://api.sidekick.example');
    expect(sidekickDashOrigin).toBe('https://dash.sidekick.example');
  });

  it('uses localhost defaults in CLI dev mode', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', '');
    vi.stubEnv('SIDEKICK_CLI_DASH_URI', '');
    vi.stubEnv('SIDEKICK_CLI_DEV', '1');

    const { sidekickBackendOrigin, sidekickDashOrigin } = await import(
      './fetch.js'
    );

    expect(sidekickBackendOrigin).toBe('http://localhost:8888');
    expect(sidekickDashOrigin).toBe('http://localhost:3000');
  });

  it('has no default server or dashboard', async () => {
    vi.stubEnv('SIDEKICK_CLI_API_URI', '');
    vi.stubEnv('SIDEKICK_CLI_DASH_URI', '');
    vi.stubEnv('SIDEKICK_CLI_DEV', '');

    const {
      sidekickBackendOrigin,
      sidekickDashOrigin,
      requireBackendOrigin,
      requireDashOrigin,
    } = await import('./fetch.js');

    expect(sidekickBackendOrigin).toBeNull();
    expect(sidekickDashOrigin).toBeNull();
    expect(() => requireBackendOrigin()).toThrow(
      'No SidekickDB server URL configured. Set the SIDEKICK_CLI_API_URI environment variable',
    );
    expect(() => requireDashOrigin()).toThrow(
      'No SidekickDB dashboard URL configured. Set the SIDEKICK_CLI_DASH_URI environment variable',
    );
  });
});
