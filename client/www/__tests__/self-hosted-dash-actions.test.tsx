// SidekickDB: a self-hosted dashboard does not lead people to actions the
// server refuses.
import { afterEach, expect, test, vi } from 'vitest';
import type { SidekickApp, OAuthServiceProvider } from '@/lib/types';
import type { Role } from '@/pages/dash';
import type { Workspace } from '@/lib/hooks/useWorkspace';

// The billing response that tells a self-hosted dashboard whether the
// included plan can be activated. An empty path is no request, as in SWR.
const billing = vi.hoisted(() => ({
  paths: [] as string[],
  current: { isLoading: false, data: { 'self-hosted-plan-enabled': true } } as {
    isLoading: boolean;
    data?: { 'self-hosted-plan-enabled': boolean };
    error?: Error;
  },
}));
vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAuthedFetch: (path: string) => {
    billing.paths.push(path);
    return path ? billing.current : { isLoading: false };
  },
}));
vi.mock('@/components/dash/MainDashLayout', () => ({
  useFetchedDash: () => ({
    data: {
      apps: [],
      currentWorkspaceId: 'org-1',
      user: { email: 'me@example.com' },
      workspace: {
        type: 'org',
        id: 'org-1',
        org: { id: 'org-1', role: 'owner' },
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
  billing.paths = [];
  billing.current = {
    isLoading: false,
    data: { 'self-hosted-plan-enabled': true },
  };
  vi.unstubAllEnvs();
  vi.resetModules();
});

// Loads the renderer with the components so both use the same React.
async function load(selfHosted: boolean) {
  vi.stubEnv('NEXT_PUBLIC_SELF_HOSTED', selfHosted ? 'true' : '');
  vi.resetModules();
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { AddGoogleClientForm } = await import('@/components/dash/auth/Google');
  const { Admin } = await import('@/components/admin/AdminPage');
  const { Members } = await import('@/components/dash/org-management/Members');

  const googleForm = () =>
    renderToStaticMarkup(
      <AddGoogleClientForm
        app={{ id: 'app-1' } as SidekickApp}
        provider={{ id: 'p-1' } as OAuthServiceProvider}
        onAddClient={() => {}}
        onCancel={() => {}}
        usedClientNames={new Set()}
      />,
    );

  const admin = (role: Role, workspace?: Workspace) =>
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
        workspace={workspace ?? { type: 'personal', apps: [] }}
      />,
    );

  const orgMembers = () => renderToStaticMarkup(<Members />);

  return { googleForm, admin, orgMembers };
}

// Each test imports the dashboard components and lib/config afresh, which is
// slow on a busy CI runner.
const slow = { timeout: 60_000 };

const sharedHint = 'If this server has shared dev credentials configured';

test(
  'self-hosted: a new Google web client starts with your own credentials',
  slow,
  async () => {
    const html = (await load(true)).googleForm();
    expect(html).toContain('Client ID from');
    expect(html).not.toContain(sharedHint);
    expect(html).toContain('Use dev credentials');
  },
);

test(
  'hosted: a new Google web client starts with dev credentials',
  slow,
  async () => {
    const html = (await load(false)).googleForm();
    expect(html).toContain(sharedHint);
  },
);

test(
  'self-hosted: only the owner gets the action to activate the included plan',
  slow,
  async () => {
    const { admin } = await load(true);
    expect(admin('owner')).toContain('Activate Pro for free');

    const html = admin('admin');
    expect(html).not.toContain('Activate Pro for free');
    expect(html).toContain('An owner of this app can activate it');
  },
);

const included = 'The Pro plan is included with this self-hosted instance';
const upgrade = 'Upgrade to a paid plan to invite teammates to this app.';
const askOperator = 'Ask its operator.';
const orgWorkspace = {
  type: 'org',
  org: { id: 'org-1', paid: false },
  members: [],
  apps: [],
} as unknown as Workspace;

// No button or link to a Billing tab, which self-hosted builds do not have.
function expectNoBillingLink(html: string) {
  expect(html).not.toContain('Upgrade to Pro');
  expect(html).not.toContain('startup plan');
  expect(html).not.toContain('tab=billing');
}

test(
  'self-hosted: a server without the included plan points to its operator',
  slow,
  async () => {
    billing.current = {
      isLoading: false,
      data: { 'self-hosted-plan-enabled': false },
    };
    const { admin, orgMembers } = await load(true);
    for (const role of ['owner', 'admin'] as Role[]) {
      for (const workspace of [undefined, orgWorkspace]) {
        const html = admin(role, workspace);
        expect(html).not.toContain(included);
        expect(html).not.toContain('Activate Pro for free');
        expect(html).not.toContain(upgrade);
        expect(html).toContain(askOperator);
        expectNoBillingLink(html);
      }
    }

    const org = orgMembers();
    expect(org).not.toContain('Activate Startup for free');
    expect(org).toContain('>Invite<');
    expect(org).not.toMatch(/<button[^>]*><button/);
    expectNoBillingLink(org);
  },
);

test(
  'self-hosted: a failed billing request offers no plan and no link',
  slow,
  async () => {
    // SWR sets isLoading again on each retry while no data is cached.
    billing.current = { isLoading: true, error: new Error('failed') };
    const { admin, orgMembers } = await load(true);
    const html = admin('owner', orgWorkspace);
    expect(html).not.toContain(included);
    expect(html).not.toContain('Activate Pro for free');
    expect(html).toContain(askOperator);
    expectNoBillingLink(html);

    const org = orgMembers();
    expect(org).not.toContain('Activate Startup for free');
    expect(org).toContain('>Invite<');
  },
);

test(
  'self-hosted: the included plan is offered on a server that has it',
  slow,
  async () => {
    const { admin, orgMembers } = await load(true);
    const html = admin('owner');
    expect(html).toContain(included);
    expect(html).not.toContain(upgrade);
    expect(html).not.toContain(askOperator);

    const org = orgMembers();
    expect(org).toContain('Activate Startup for free');
    expect(org).not.toContain('>Invite<');
  },
);

test(
  'self-hosted: no plan callout while the server has not answered',
  slow,
  async () => {
    billing.current = { isLoading: true };
    const { admin, orgMembers } = await load(true);
    const html = admin('owner');
    expect(html).not.toContain(included);
    expect(html).not.toContain(upgrade);
    expect(html).not.toContain(askOperator);

    const org = orgMembers();
    expect(org).not.toContain('Activate Startup for free');
    expect(org).not.toContain('>Invite<');
  },
);

test(
  'hosted: the app asks for no billing and keeps the upgrade callout',
  slow,
  async () => {
    const { admin } = await load(false);
    const html = admin('owner', orgWorkspace);
    expect(billing.paths).toEqual(['']);
    expect(html).toContain(upgrade);
    expect(html).toContain('Upgrade to Pro');
    expect(html).toContain('Or upgrade the org to the startup plan');
    expect(html).toContain('/dash/org?org=org-1&amp;tab=billing');
    expect(html).not.toContain(included);
    expect(html).not.toContain(askOperator);
  },
);

test(
  'hosted: the org page asks for no billing and keeps the Invite button',
  slow,
  async () => {
    const { orgMembers } = await load(false);
    const org = orgMembers();
    expect(billing.paths).toEqual(['']);
    expect(org).toContain('>Invite<');
    expect(org).not.toContain('Activate Startup for free');
  },
);
