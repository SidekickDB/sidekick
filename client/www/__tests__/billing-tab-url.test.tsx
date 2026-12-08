// SidekickDB: a self-hosted dashboard learns from the server whether billing
// is on. Until it has, the Billing tab is not shown, but the effects that fill
// in the URL must keep t=billing so the tab opens once the answer arrives.
import { afterEach, expect, test, vi } from 'vitest';

type Billing = { isLoading: boolean; data?: Record<string, unknown> };

const state = vi.hoisted(() => ({
  billing: { isLoading: true } as Billing,
  // What the server answers when asked about an app that is not in the list.
  appLookup: {} as Record<string, unknown>,
  query: {} as Record<string, string>,
  replaced: [] as unknown[],
  effects: [] as (() => unknown)[],
}));

// A server render does not run effects. Collect them and run them after it.
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const useEffect = (effect: () => unknown) => {
    // The sidebar's own effects (its keyboard shortcut, the phone-width
    // check) need a browser window and write nothing to the URL.
    const stack = new Error().stack ?? '';
    if (/components\/(shadcn\/ui\/sidebar|hooks\/use-mobile)\./.test(stack)) {
      return;
    }
    state.effects.push(effect);
  };
  return { ...react, default: { ...react, useEffect }, useEffect };
});
// Nav puts its top bar in a portal, which a server render cannot do.
vi.mock('react-dom', async (importOriginal) => {
  const reactDom = await importOriginal<typeof import('react-dom')>();
  const createPortal = () => null;
  return { ...reactDom, default: { ...reactDom, createPortal }, createPortal };
});
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAuthedFetch: (path: string) =>
    path ? { ...state.billing, mutate: () => {} } : { isLoading: false },
}));
vi.mock('@/lib/fetch', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  jsonFetch: async () => state.appLookup,
}));
vi.mock('@/components/dash/MainDashLayout', () => ({
  MainDashLayout: () => null,
  useFetchedDash: () => ({
    refetch: () => {},
    setWorkspace: () => {},
    data: {
      apps: [
        {
          id: 'app-1',
          title: 'App',
          admin_token: 'token',
          user_app_role: 'owner',
          members: [],
          invites: [],
        },
      ],
      currentWorkspaceId: 'personal',
      user: { email: 'me@example.com' },
      workspace: { type: 'personal', id: 'personal', apps: [] },
    },
  }),
}));
vi.mock('@/components/clientOnlyPage', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  asClientOnlyPage: (Component: unknown) => Component,
  useReadyRouter: () => ({
    query: state.query,
    replace: (to: unknown) => {
      state.replaced.push(to);
    },
  }),
}));
// lib/toast.js has JSX in a .js file, which the test transform does not read.
vi.mock('@/lib/toast', () => ({
  errorToast: () => {},
  infoToast: () => {},
  successToast: () => {},
}));

afterEach(() => {
  state.billing = { isLoading: true };
  state.appLookup = {};
  state.query = {};
  state.replaced = [];
  state.effects = [];
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

// Renders the dashboard page for a URL, runs its effects, and returns what
// they wrote to the URL.
async function urlWrites(query: Record<string, string>, billing: Billing) {
  state.query = query;
  state.billing = billing;
  vi.stubEnv('NEXT_PUBLIC_SELF_HOSTED', 'true');
  vi.resetModules();
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: Dash } = await import('@/pages/dash');

  // Stubbed only for the render: libraries take a document at import time to
  // mean a browser.
  vi.stubGlobal('document', { getElementById: () => null });
  const html = renderToStaticMarkup(<Dash />);
  vi.unstubAllGlobals();
  for (const effect of state.effects) {
    effect();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { html, replaced: state.replaced };
}

const loading: Billing = { isLoading: true };
const billingOn: Billing = {
  isLoading: false,
  data: { 'billing-enabled': true },
};
const billingOff: Billing = {
  isLoading: false,
  data: { 'billing-enabled': false },
};

// Importing the dashboard page afresh is slow on a busy CI runner.
const slow = { timeout: 60_000 };

test(
  'a link to the Billing tab without an app keeps t=billing while billing loads',
  slow,
  async () => {
    const { replaced } = await urlWrites({ s: 'main', t: 'billing' }, loading);
    expect(replaced).toEqual([
      { query: { s: 'main', app: 'app-1', t: 'billing' } },
    ]);
  },
);

test(
  'a link to the Billing tab of an app that is gone keeps t=billing',
  slow,
  async () => {
    const { replaced } = await urlWrites(
      { s: 'main', app: 'gone', t: 'billing' },
      loading,
    );
    expect(replaced).toEqual([
      { query: { s: 'main', app: 'app-1', t: 'billing' } },
    ]);
  },
);

test(
  'a link to the Billing tab of an app in another org keeps t=billing',
  slow,
  async () => {
    state.appLookup = { app: { org_id: 'org-2' } };
    const { replaced } = await urlWrites(
      { s: 'main', app: 'gone', t: 'billing' },
      loading,
    );
    expect(replaced).toEqual([
      { query: { s: 'main', app: 'gone', org: 'org-2', t: 'billing' } },
    ]);
  },
);

test(
  'the Billing tab is in the page only once the server says billing is on',
  slow,
  async () => {
    const url = { s: 'main', app: 'app-1', t: 'billing' };
    for (const billing of [loading, billingOff]) {
      const { html, replaced } = await urlWrites(url, billing);
      expect(html).toContain('Home');
      expect(html).not.toContain('Billing');
      expect(replaced).toEqual([]);
      state.effects = [];
    }

    const { html } = await urlWrites(url, billingOn);
    expect(html).toContain('Billing');
  },
);
