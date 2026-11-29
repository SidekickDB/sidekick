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

describe('fetchJson errors', () => {
  async function fetchJsonWith(response: Response) {
    vi.stubEnv('SIDEKICK_CLI_API_URI', 'https://api.sidekick.example');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    const { fetchJson } = await import('./fetch.js');
    return fetchJson({ path: '/dash/me', authToken: null });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the message of a JSON error body', async () => {
    await expect(
      fetchJsonWith(Response.json({ message: 'nope' }, { status: 400 })),
    ).rejects.toThrow('nope');
  });

  it('shows the first hint error of a JSON error body', async () => {
    await expect(
      fetchJsonWith(
        Response.json(
          { hint: { errors: [{ message: 'bad field' }] } },
          { status: 400 },
        ),
      ),
    ).rejects.toThrow('bad field');
  });

  it('names the HTTP status when the error body is HTML', async () => {
    const result = fetchJsonWith(
      new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    await expect(result).rejects.toBeInstanceOf(Error);
    await expect(result).rejects.not.toBeInstanceOf(TypeError);
    await expect(result).rejects.toThrow(
      'Request to /dash/me failed with HTTP 502 Bad Gateway',
    );
  });

  it('names the HTTP status when the error body is empty', async () => {
    await expect(
      fetchJsonWith(new Response(null, { status: 500 })),
    ).rejects.toThrow('Request to /dash/me failed with HTTP 500');
  });
});
