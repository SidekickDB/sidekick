import { afterEach, describe, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

// Starting the module runs the hosted (SSE) server, which reads
// SIDEKICK_API_URL first and exits when it is missing.
async function startHosted(apiURL: string) {
  vi.stubEnv('SERVER_TYPE', 'http');
  vi.stubEnv('HONEYCOMB_API_KEY', '');
  vi.stubEnv('SIDEKICK_API_URL', apiURL);
  const exited = new Promise<void>((resolve) => {
    vi.spyOn(process, 'exit').mockImplementation((() => {
      resolve();
    }) as typeof process.exit);
  });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await import('../src/index.ts');
  await exited;
  return error.mock.calls.flat().map(String).join('\n');
}

// Importing the whole server is slow on a cold CI runner.
const timeout = 30_000;

describe('MCP hosted server configuration', () => {
  test(
    'fails when SIDEKICK_API_URL is missing',
    async () => {
      expect(await startHosted('')).toContain(
        'Missing environment variable SIDEKICK_API_URL',
      );
    },
    timeout,
  );

  test(
    'fails the same way when SIDEKICK_API_URL is blank',
    async () => {
      expect(await startHosted('   ')).toContain(
        'Missing environment variable SIDEKICK_API_URL',
      );
    },
    timeout,
  );
});
