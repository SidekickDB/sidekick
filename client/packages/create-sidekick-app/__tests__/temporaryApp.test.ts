import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The response of a server with temporary apps turned off.
const refusal = {
  type: 'permission-denied',
  message:
    'Temporary apps are turned off on this server. An operator can turn them on in Deployment Settings, Temporary apps.',
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('SIDEKICK_CLI_API_URI', 'http://127.0.0.1:1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(refusal), { status: 400 })),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const project = (temporary: boolean) => ({
  base: 'next-js-app-dir' as const,
  ruleFiles: null,
  appName: 'my-app',
  prompt: null,
  createRepo: false,
  app: null,
  token: null,
  yes: true,
  temporary,
});

it('shows the server message and suggests logging in when a temporary app is refused', async () => {
  vi.stubEnv('SIDEKICK_CLI_FORCE_EPHEMERAL', '1');
  const { tryConnectApp, temporaryAppLoginHint } = await import(
    '../src/login.js'
  );
  const run = tryConnectApp('my-app', project(false));
  await expect(run).rejects.toThrow(
    `${refusal.message}\n${temporaryAppLoginHint}`,
  );
});

it('suggests a regular app, not logging in, to a logged-in user', async () => {
  vi.stubEnv('SIDEKICK_CLI_AUTH_TOKEN', 'made-up-token');
  const { tryConnectApp, temporaryAppRegularAppHint } = await import(
    '../src/login.js'
  );
  const run = tryConnectApp('my-app', project(true));
  await expect(run).rejects.toThrow(
    `${refusal.message}\n${temporaryAppRegularAppHint}`,
  );
});
