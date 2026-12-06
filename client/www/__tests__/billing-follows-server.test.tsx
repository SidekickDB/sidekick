// SidekickDB: billing in the dashboard follows the server's `billing-enabled`,
// not the build, and checkout opens the url the server returns.
import fs from 'fs';
import path from 'path';
import { afterEach, expect, test, vi } from 'vitest';
import type { SidekickApp } from '@/lib/types';
import type { Role } from '@/pages/dash';
import type { Workspace } from '@/lib/hooks/useWorkspace';

type Billing = {
  isLoading: boolean;
  data?: Record<string, unknown>;
  error?: Error;
};

const free = {
  'subscription-name': 'Free',
  'subscription-source': null,
  'stripe-subscription-id': null,
  'total-app-bytes': 0,
  'total-storage-bytes': 0,
  'customer-balance': null,
};
const billingOn: Billing = {
  isLoading: false,
  data: { ...free, 'self-hosted-plan-enabled': false, 'billing-enabled': true },
};
const billingOff: Billing = {
  isLoading: false,
  data: { ...free, 'self-hosted-plan-enabled': true, 'billing-enabled': false },
};
const loading: Billing = { isLoading: true };
// SWR sets isLoading again on each retry while no data is cached.
const failed: Billing = { isLoading: true, error: new Error('failed') };

const state = vi.hoisted(() => ({
  billing: { isLoading: true } as {
    isLoading: boolean;
    data?: Record<string, unknown>;
    error?: Error;
  },
  fetches: [] as { path: string; init: RequestInit }[],
  session: {} as Record<string, unknown>,
}));

vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAuthedFetch: (path: string) =>
    path ? { ...state.billing, mutate: () => {} } : { isLoading: false },
}));
vi.mock('@/lib/fetch', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  jsonFetch: async (path: string, init: RequestInit) => {
    state.fetches.push({ path, init });
    return state.session;
  },
}));
vi.mock('@/components/dash/MainDashLayout', () => ({
  useFetchedDash: () => ({
    refetch: () => {},
    data: {
      apps: [],
      currentWorkspaceId: 'org-1',
      user: { email: 'me@example.com' },
      workspace: {
        type: 'org',
        id: 'org-1',
        org: { id: 'org-1', role: 'owner', paid: false },
        members: [],
        invites: [],
      },
    },
  }),
}));
vi.mock('@/components/clientOnlyPage', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useReadyRouter: () => ({ replace: () => {} }),
}));
vi.mock('@/lib/hooks/useOrgPaid', () => ({ useOrgPaid: () => false }));
// HomeButton reads window.location, which a server render does not have.
vi.mock('@/pages/dash', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  HomeButton: () => null,
}));
// lib/toast.js has JSX in a .js file, which the test transform does not read.
vi.mock('@/lib/toast', () => ({
  errorToast: () => {},
  infoToast: () => {},
  successToast: () => {},
}));

afterEach(() => {
  state.billing = { isLoading: true };
  state.fetches = [];
  state.session = {};
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const orgWorkspace = {
  type: 'org',
  org: { id: 'org-1', paid: false },
  members: [],
  apps: [],
} as unknown as Workspace;

// Loads the renderer with the components so both use the same React.
async function load(selfHosted: boolean, billing: Billing) {
  state.billing = billing;
  vi.stubEnv('NEXT_PUBLIC_SELF_HOSTED', selfHosted ? 'true' : '');
  vi.resetModules();
  const { renderToStaticMarkup } = await import('react-dom/server');
  // AdminPage first: it and pages/dash import each other, and it must get the
  // mocked HomeButton.
  const { Admin } = await import('@/components/admin/AdminPage');
  const { billingShown } = await import('@/lib/billing');
  const { mainTabsFor } = await import('@/pages/dash');
  const { orgTabsFor } = await import('@/pages/dash/org');
  const { default: Billing } = await import('@/components/dash/Billing');
  const { OrgBilling } = await import(
    '@/components/dash/org-management/OrgBilling'
  );

  const shown = billingShown(billing);
  return {
    shown,
    appTabs: (role: Role) => mainTabsFor(role, shown).map((t) => t.id),
    orgTabs: (role: Role) => orgTabsFor(role, shown).map((t) => t.id),
    admin: (role: Role) =>
      renderToStaticMarkup(
        <Admin
          app={
            {
              id: 'app-1',
              pro: false,
              title: 'App',
              admin_token: 'token',
              members: [],
              invites: [],
            } as unknown as SidekickApp
          }
          onDelete={() => {}}
          role={role}
          nav={() => {}}
          workspace={orgWorkspace}
        />,
      ),
    appBilling: () => renderToStaticMarkup(<Billing appId="app-1" />),
    orgBilling: () => renderToStaticMarkup(<OrgBilling />),
  };
}

// Each test imports the dashboard components and lib/config afresh, which is
// slow on a busy CI runner.
const slow = { timeout: 60_000 };

test(
  'self-hosted, billing on: Billing tabs, Upgrade buttons and links to them',
  slow,
  async () => {
    const d = await load(true, billingOn);
    expect(d.shown).toBe(true);
    expect(d.appTabs('collaborator')).toContain('billing');
    expect(d.orgTabs('collaborator')).toContain('billing');

    const admin = d.admin('owner');
    expect(admin).toContain(
      'Upgrade to a paid plan to invite teammates to this app.',
    );
    expect(admin).toContain('Upgrade to Pro');
    expect(admin).toContain('/dash/org?org=org-1&amp;tab=billing');
    expect(admin).not.toContain('Ask its operator.');
    expect(admin).not.toContain('Activate Pro for free');

    const app = d.appBilling();
    expect(app).toContain('Upgrade to Pro');
    expect(app).not.toContain('Activate Pro for free');

    const org = d.orgBilling();
    expect(org).toContain('Upgrade to Startup');
    expect(org).not.toContain('Activate Startup for free');
  },
);

test(
  'self-hosted, billing off: the included plan and no Billing tab',
  slow,
  async () => {
    const d = await load(true, billingOff);
    expect(d.shown).toBe(false);
    for (const role of ['collaborator', 'admin', 'owner'] as Role[]) {
      expect(d.appTabs(role)).not.toContain('billing');
      expect(d.orgTabs(role)).not.toContain('billing');
    }
    expect(d.orgTabs('owner')).toEqual(['members', 'manage']);

    const admin = d.admin('owner');
    expect(admin).toContain('Activate Pro for free');
    expect(admin).not.toContain('Upgrade to Pro');
    expect(admin).not.toContain('tab=billing');

    expect(d.appBilling()).toContain('Activate Pro for free');
    expect(d.appBilling()).not.toContain('Upgrade to Pro');
    expect(d.orgBilling()).toContain('Activate Startup for free');
    expect(d.orgBilling()).not.toContain('Upgrade to Startup');
  },
);

for (const [name, billing] of [
  ['while the billing response loads', loading],
  ['when the billing request fails', failed],
] as [string, Billing][]) {
  test(
    `self-hosted, ${name}: no Billing tab and no Upgrade button`,
    slow,
    async () => {
      const d = await load(true, billing);
      expect(d.shown).toBe(false);
      expect(d.appTabs('owner')).not.toContain('billing');
      expect(d.orgTabs('owner')).not.toContain('billing');

      for (const html of [d.admin('owner'), d.appBilling(), d.orgBilling()]) {
        expect(html).not.toContain('Upgrade to Pro');
        expect(html).not.toContain('Upgrade to Startup');
        expect(html).not.toContain('tab=billing');
      }
    },
  );
}

test(
  'not self-hosted: billing is shown without asking the server',
  slow,
  async () => {
    const d = await load(false, loading);
    expect(d.shown).toBe(true);
    expect(d.appTabs('collaborator')).toContain('billing');
    expect(d.orgTabs('collaborator')).toContain('billing');
  },
);

function stubWindow() {
  const assign = vi.fn();
  const open = vi.fn();
  vi.stubGlobal('window', { location: { assign }, open });
  return { assign, open };
}

test('checkout goes to the url the server returns', slow, async () => {
  const { assign, open } = stubWindow();
  state.session = {
    id: 'cs_test_1',
    url: 'https://checkout.example.test/cs_test_1',
  };
  const { openCheckout } = await import('@/lib/billing');

  await openCheckout(
    'http://localhost:8888/dash/apps/app-1/checkout_session',
    'tok',
  );

  expect(state.fetches).toHaveLength(1);
  expect(state.fetches[0].path).toBe(
    'http://localhost:8888/dash/apps/app-1/checkout_session',
  );
  expect(state.fetches[0].init.method).toBe('POST');
  expect(state.fetches[0].init.headers).toMatchObject({
    Authorization: 'Bearer tok',
  });
  expect(assign).toHaveBeenCalledExactlyOnceWith(
    'https://checkout.example.test/cs_test_1',
  );
  expect(open).not.toHaveBeenCalled();
});

test('checkout without a url fails and goes nowhere', slow, async () => {
  const { assign } = stubWindow();
  state.session = { id: 'cs_test_1' };
  const { openCheckout } = await import('@/lib/billing');

  await expect(
    openCheckout('http://x/checkout_session', 'tok'),
  ).rejects.toThrow('Failed to create checkout session');
  expect(assign).not.toHaveBeenCalled();
});

test('the customer portal opens the url the server returns', slow, async () => {
  const { assign, open } = stubWindow();
  state.session = { url: 'https://portal.example.test/p_1' };
  const { openPortal } = await import('@/lib/billing');

  await openPortal('http://x/portal_session', 'tok');

  expect(open).toHaveBeenCalledExactlyOnceWith(
    'https://portal.example.test/p_1',
    '_blank',
  );
  expect(assign).not.toHaveBeenCalled();
});

test('the dashboard has no Stripe.js and no Stripe key', () => {
  const www = path.resolve(__dirname, '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(www, 'package.json'), 'utf8'),
  );
  expect(Object.keys(pkg.dependencies)).not.toContain('@stripe/stripe-js');

  for (const file of [
    'lib/config.ts',
    'lib/billing.ts',
    'components/dash/Billing.tsx',
    'components/dash/Orgs.tsx',
    'components/dash/org-management/OrgBilling.tsx',
  ]) {
    const text = fs.readFileSync(path.join(www, file), 'utf8');
    expect(text, file).not.toMatch(/stripe-js|loadStripe|js\.stripe\.com/);
    expect(text, file).not.toMatch(/pk_(test|live)_/);
  }
});
