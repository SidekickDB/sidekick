import {
  ArchiveIcon,
  BoxIcon,
  CodeIcon,
  CreditCardIcon,
  ExternalLinkIcon,
  FlaskConicalIcon,
  FunnelIcon,
  HomeIcon,
  IdCardIcon,
  LockIcon,
  SearchIcon,
  ShieldCheckIcon,
  StarIcon,
} from 'lucide-react';
import { Explorer as NewExplorer } from '@sidekickdb/components';
import { init } from '@sidekickdb/react';
import produce from 'immer';
import Head from 'next/head';
import NextLink from 'next/link';
import {
  Fragment,
  ReactElement,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePostHog } from 'posthog-js/react';

import config, { cliOauthParamName, isSelfHosted } from '@/lib/config';
import { TokenContext } from '@/lib/contexts';
import { useAuthedFetch } from '@/lib/auth';
import { billingShown } from '@/lib/billing';
import { jsonFetch } from '@/lib/fetch';
import { successToast } from '@/lib/toast';
import {
  AppsSubscriptionResponse,
  SidekickApp,
  SchemaNamespace,
} from '@/lib/types';
import { titleComparator } from '@/lib/app';
import { getPinnedAppIds, togglePinnedApp } from '@/lib/pinnedApps';

import { AppStart } from '@/components/dash/HomeStartGuide';
import { Perms } from '@/components/dash/Perms';
import { Schema } from '@/components/dash/Schema';

import { Admin } from '@/components/admin/AdminPage';
import {
  asClientOnlyPage,
  ClientOnly,
  useReadyRouter,
} from '@/components/clientOnlyPage';
import { AppAuth } from '@/components/dash/AppAuth';
import Billing from '@/components/dash/Billing';
import { QueryInspector } from '@/components/dash/explorer/QueryInspector';
import {
  MainDashLayout,
  useFetchedDash,
} from '@/components/dash/MainDashLayout';
import OAuthApps from '@/components/dash/OAuthApps';
import { Backups } from '@/components/dash/Backups';
import { Sandbox } from '@/components/dash/Sandbox';
import { Webhooks } from '@/components/dash/Webhooks';
import WebhookIcon from '@/components/icons/WebhookIcon';
import {
  Badge,
  Card,
  CardContent,
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxSeparator,
  Copyable,
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
  SectionHeading,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SmallCopyable,
  TabBar,
  TabItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  twel,
} from '@/components/dash/ui';
import { SearchFilter, useSchemaQuery } from '@/lib/hooks/explorer';
import useLocalStorage from '@/lib/hooks/useLocalStorage';
import { getLocallySavedApp, setLocallySavedApp } from '@/lib/locallySavedApp';
import clsx from 'clsx';
import { createPortal } from 'react-dom';
import { NextPageWithLayout } from '../_app';
import { capitalize } from 'lodash';
import { Workspace } from '@/lib/hooks/useWorkspace';
import AnimatedCounter from '@/components/AnimatedCounter';
import { useDarkMode } from '@/components/dash/DarkModeToggle';
import {
  parseAsBoolean,
  parseAsInteger,
  parseAsJson,
  parseAsString,
  useQueryStates,
} from 'nuqs';
import { useExplorerState } from '@/lib/hooks/useExplorerState';

// (XXX): we may want to expose this underlying type
type SidekickReactClient = ReturnType<typeof init>;

export type Role = 'collaborator' | 'admin' | 'owner' | 'app-member';

export const roleOrder = [
  'collaborator',
  'admin',
  'owner',
  'app-member',
] as const;

// Types for connection count
type AppStatsResponse = {
  count: number;
  origins: Record<string, number>;
};

// API function to fetch app stats
async function fetchAppStats(
  token: string,
  appId: string,
): Promise<AppStatsResponse> {
  return jsonFetch(`${config.apiURI}/dash/apps/${appId}/stats`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
  });
}

type MainTabId =
  | 'home'
  | 'explorer'
  | 'schema'
  | 'repl'
  | 'sandbox'
  | 'perms'
  | 'auth'
  | 'webhooks'
  | 'backups'
  | 'email'
  | 'team'
  | 'admin'
  | 'billing'
  | 'oauth-apps';

type UserSettingsTabId = 'pat' | 'oauth-apps';

type Screen =
  | 'main' // app details
  | 'user-settings'
  | 'invites'
  | 'new'
  | 'personal-access-tokens';

const defaultTab: MainTabId | UserSettingsTabId = 'home';

interface Tab<TabId> {
  id: TabId;
  title: string;
  icon?: React.ReactNode;
  minRole?: 'admin' | 'owner';
}

const makeIcon = (Icon: React.ComponentType<{ className?: string }>) => {
  return <Icon className="size-3.5" />;
};

const mainTabs: Tab<MainTabId>[] = [
  { id: 'home', title: 'Home', icon: makeIcon(HomeIcon) },
  { id: 'explorer', title: 'Explorer', icon: makeIcon(FunnelIcon) },
  { id: 'schema', title: 'Schema', icon: makeIcon(CodeIcon) },
  { id: 'perms', title: 'Permissions', icon: makeIcon(LockIcon) },
  { id: 'auth', title: 'Auth', icon: makeIcon(IdCardIcon) },
  { id: 'webhooks', title: 'Webhooks', icon: makeIcon(WebhookIcon) },
  { id: 'backups', title: 'Backups', icon: makeIcon(ArchiveIcon) },
  { id: 'repl', title: 'Query Inspector', icon: makeIcon(SearchIcon) },
  { id: 'sandbox', title: 'Sandbox', icon: makeIcon(FlaskConicalIcon) },
  {
    id: 'admin',
    title: 'Admin',
    minRole: 'admin',
    icon: makeIcon(ShieldCheckIcon),
  },
  // SidekickDB: shown only when billing is (lib/billing.ts, mainTabsFor).
  { id: 'billing', title: 'Billing', icon: makeIcon(CreditCardIcon) },
  { id: 'oauth-apps', title: 'OAuth Apps', icon: makeIcon(BoxIcon) },
];

const userTabs: Tab<UserSettingsTabId>[] = [
  { id: 'oauth-apps', title: 'OAuth Apps' },
  { id: 'pat', title: 'Access Tokens' },
];

const mainTabIndex = new Map(mainTabs.map((t) => [t.id, t]));

export function isMinRole(minRole: Role, role: Role) {
  return roleOrder.indexOf(role) >= roleOrder.indexOf(minRole);
}

// COMPONENTS

const Dash: NextPageWithLayout = asClientOnlyPage(DashV2);

export default Dash;

Dash.getLayout = function getLayout(page: ReactElement) {
  return (
    <ClientOnly>
      <MainDashLayout>{page}</MainDashLayout>
    </ClientOnly>
  );
};

function DashV2() {
  return <Dashboard key="root" />;
}

function isTabAvailable(tab: Tab<MainTabId>, role: Role) {
  return tab.minRole ? role && isMinRole(tab.minRole, role) : true;
}

// SidekickDB: the tabs a role sees; Billing only where billing is shown.
export function mainTabsFor(role: Role, showBilling: boolean) {
  return mainTabs.filter(
    (t) => isTabAvailable(t, role) && (t.id !== 'billing' || showBilling),
  );
}

function screenTab(screen: Screen, tab: string | null | undefined) {
  return tab && mainTabIndex.has(tab as MainTabId) ? tab : defaultTab;
}

const getInitialApp = (apps: SidekickApp[], workspaceId: string) => {
  const firstApp = apps?.[0];
  if (!firstApp) return;

  const lastApp = getLocallySavedApp(workspaceId);
  const lastAppId =
    lastApp && Boolean(apps.find((a) => a.id === lastApp.id))
      ? lastApp.id
      : null;

  const defaultAppId = lastAppId ?? firstApp.id;
  if (!defaultAppId) return;
  return defaultAppId;
};

const roleIndexed: Role[] = ['collaborator', 'admin', 'owner'];

export const getRole = (
  dataFromDash: ReturnType<typeof useFetchedDash>['data'],
  app: SidekickApp,
): Role => {
  if (dataFromDash.workspace.type === 'personal') {
    return app.user_app_role;
  } else {
    if (dataFromDash.workspace.org.role === 'app_member') {
      return app.user_app_role;
    }
    // return the max between the two roles
    return roleIndexed.reduce((max, role) => {
      if (dataFromDash.workspace.type === 'personal') {
        return app.user_app_role; // should never hit this
      }
      if (dataFromDash.workspace.org.role === role) return role;
      if (app.user_app_role === role) return role;
      return max;
    }, roleIndexed[0]);
  }
};

function Dashboard() {
  const token = useContext(TokenContext);
  const router = useReadyRouter();
  const fetchedDash = useFetchedDash();
  const posthog = usePostHog();
  const apps = fetchedDash.data.apps;

  const appId =
    (router.query.app as string) ||
    getInitialApp(apps, fetchedDash.data.currentWorkspaceId);

  // SidekickDB: a self-hosted dashboard asks the server whether billing is on.
  const appBilling = useAuthedFetch<AppsSubscriptionResponse>(
    isSelfHosted && appId ? `${config.apiURI}/dash/apps/${appId}/billing` : '',
  );
  const showBilling = billingShown(appBilling);

  const screen = ((router.query.s as string) || 'main') as Screen;
  // queryTab is what the URL asks for and what the effects below write back,
  // so t=billing survives until the server has said whether billing is on.
  const queryTab = screenTab(screen, router.query.t as string);
  const tab = queryTab === 'billing' && !showBilling ? defaultTab : queryTab;

  const dashResponse = useFetchedDash();
  const cliNormalTicket = router.query.ticket as string | undefined;
  const cliOauthTicket = router.query[cliOauthParamName] as string | undefined;

  const cliTicketQuery = {
    ...(cliNormalTicket ? { ticket: cliNormalTicket } : {}),
    ...(cliOauthTicket ? { [cliOauthParamName]: cliOauthTicket } : {}),
  };

  // Local states
  const [hideAppId, setHideAppId] = useLocalStorage('hide_app_id', false);

  const [connection, setConnection] = useState<{
    db: SidekickReactClient;
  } | null>(null);

  // backwards compatible routing
  useEffect(() => {
    if (screen === 'new') {
      router.replace('/dash/new');
      return;
    }
    if (screen === 'invites') {
      router.replace('/dash/user-settings?tab=invites');
      return;
    }
    if (screen === 'user-settings' || screen === 'personal-access-tokens') {
      if (tab === 'oauth-apps') {
        router.replace('/dash/user-settings?tab=oauth');
        return;
      }
      router.replace('/dash/user-settings');
    }
  }, []);

  const app = apps?.find((a) => a.id === appId);

  // ui
  const showApp = app && connection && screen === 'main';

  // set the query params if there are none
  useEffect(() => {
    if (!app) return;
    if (!router.query.app || !router.query.t) {
      router.replace({
        query: {
          s: 'main',
          app: app.id,
          t: queryTab,
        },
      });
    }
  }, [app, router.query.app]);

  useEffect(() => {
    if (screen && screen !== 'main') return;

    const isAppIdValid = Boolean(apps.find((a) => a.id === appId));
    if (appId && isAppIdValid) return;

    const lastApp = getLocallySavedApp(dashResponse.data.currentWorkspaceId);

    const lastAppId =
      lastApp && Boolean(apps.find((a) => a.id === lastApp.id))
        ? lastApp.id
        : null;

    const firstApp = apps?.[0];

    const defaultAppId = lastAppId ?? firstApp?.id;

    const replaceDefault = () => {
      if (!defaultAppId) return;

      router.replace({
        query: {
          s: 'main',
          app: defaultAppId,
          t: queryTab,
        },
      });

      setLocallySavedApp({
        id: defaultAppId,
        orgId: dashResponse.data.currentWorkspaceId,
      });
    };

    if (appId && appId !== lastAppId) {
      let cancel = false;
      // If we didn't find the app, check if the app lives on
      // a different org and redirect to that.
      jsonFetch(`${config.apiURI}/dash/apps/${appId}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => {
          if (cancel) return;
          if (
            res?.app?.creator_id &&
            dashResponse.data?.currentWorkspaceId &&
            dashResponse.data?.currentWorkspaceId !== 'personal'
          ) {
            dashResponse.setWorkspace('personal');
          } else if (
            res?.app?.org_id &&
            res?.app?.org_id !== router.query.org
          ) {
            dashResponse.setWorkspace(res.app.org_id);
            router.replace({
              query: {
                s: 'main',
                app: appId,
                org: res?.app?.org_id,
                t: queryTab,
              },
            });
          } else {
            replaceDefault();
          }
        })
        .catch((e) => {
          if (!cancel) {
            replaceDefault();
          }
        });

      return () => {
        cancel = true;
      };
    }

    replaceDefault();
  }, [dashResponse.data?.currentWorkspaceId, appId, router.query.org]);

  useEffect(() => {
    if (!app) return;
    if (typeof window === 'undefined') return;

    const db = init({
      appId: app.id,
      apiURI: config.apiURI,
      websocketURI: config.websocketURI,
      // @ts-expect-error
      __adminToken: app?.admin_token,
      disableValidation: true,
    });

    setConnection({ db });
    return () => {
      db.core.shutdown();
    };
  }, [app?.id, app?.admin_token]);

  function nav(
    q: { s: string; app?: string; t?: string },
    opts?: { cb?: () => void; trackClick?: boolean },
  ) {
    // TODO: update for orgs
    if (q.app)
      setLocallySavedApp({
        id: q.app,
        orgId: dashResponse.data.currentWorkspaceId,
      });

    // Track tab navigation only for user-initiated clicks
    if (q.t && opts?.trackClick) {
      posthog.capture('dashboard_tab_click', {
        tab: q.t,
        app_id: q.app || appId,
      });
    }

    router
      .push({
        query: q,
      })
      .then(() => {
        if (opts?.cb) {
          opts.cb();
        }
      });
  }

  async function onDeleteApp(app: SidekickApp) {
    successToast(
      // SidekickDB: only the self-hosted message; the other asked for upstream's Discord.
      `${app.title} is marked for deletion. We will remove all data in 24 hours. Contact your deployment administrator if you did not mean to do this.`,
    );
    const _apps = apps.filter((a) => a.id !== app.id);
    if (dashResponse.data.workspace.type === 'personal') {
      dashResponse.mutate((data) =>
        produce(data, (d) => {
          if (d) {
            d.apps = _apps;
          }
        }),
      );
    } else {
      await dashResponse.refetch();
    }
    const _appId = _apps[0]?.id;
    nav({ s: 'main', app: _appId, t: 'hello' });
  }

  if (
    apps.length === 0 &&
    dashResponse.data.invites &&
    dashResponse.data.invites.length >= 1
  ) {
    router.replace(
      {
        pathname: '/dash/user-settings',
        query: {
          tab: 'invites',
          ...cliTicketQuery,
        },
      },
      undefined,
      {
        shallow: true,
      },
    );
  }

  if (
    apps.length === 0 &&
    (dashResponse.data.orgs || []).length === 0 &&
    dashResponse.data.invites?.length == 0
  ) {
    router.replace(
      {
        pathname: '/dash/onboarding',
        query: cliTicketQuery,
      },
      undefined,
      { shallow: true },
    );
    return;
  }

  if (apps.length === 0) {
    router.replace(
      {
        pathname: '/dash/new',
        query: cliTicketQuery,
      },
      undefined,
      { shallow: true },
    );
    return;
  }

  if (!appId || !app) {
    return <div></div>;
  }

  // Role is the max between the org and the app
  const role = getRole(dashResponse.data, app);
  const availableTabs: TabItem[] = mainTabsFor(role, showBilling).map((t) => {
    return {
      id: t.id,
      label: t.title,
      icon: t.icon,
    };
  });

  return (
    <>
      <div>
        <div className="border-border flex flex-col justify-between border-b px-3 py-2 md:flex-row md:gap-4">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold md:text-xl">{app.title}</h2>
            {app.status === 'read-only' && (
              <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                Read-only
              </Badge>
            )}
            {app.status === 'disabled' && (
              <Badge className="bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200">
                Disabled
              </Badge>
            )}
            {dashResponse.data.workspace.type === 'org' && (
              <Badge>{capitalize(dashResponse.data.workspace.org.role)}</Badge>
            )}
          </div>
          {/* SidekickDB: the copy field fades its text with nested
              opacities (2.3:1 on the header); here it takes the muted
              foreground at full opacity instead (4.5:1 or more). */}
          <div className="text-muted-foreground **:opacity-100">
            <SmallCopyable
              size="normal"
              label="Public App ID"
              value={app.id}
              hideValue={hideAppId}
              onChangeHideValue={() => {
                setHideAppId(!hideAppId);
              }}
            />
          </div>
        </div>
      </div>
      <div className="flex w-full grow flex-col overflow-hidden md:flex-row">
        <Head>
          <title>
            SidekickDB - {mainTabIndex.get(tab as MainTabId)?.title}
          </title>
        </Head>
        <Nav
          apps={apps}
          appId={appId}
          tab={tab as MainTabId}
          availableTabs={availableTabs}
          nav={(params, opts) =>
            nav({ s: 'main', app: appId, ...params }, opts)
          }
          screen={screen}
        />
        <>
          {showApp ? (
            <div
              key={appId} // Important! Re-mount all main content and reset UI state when the app id changes
              className="flex w-full flex-1 flex-col overflow-hidden"
            >
              <TabBar
                className="md:hidden"
                tabs={availableTabs}
                selectedId={tab}
                disabled={!Boolean(appId)}
                onSelect={(t) => {
                  nav(
                    { s: 'main', app: app.id, t: t.id },
                    { trackClick: true },
                  );
                }}
              />
              <div className="flex flex-1 grow flex-col overflow-y-auto">
                {connection ? (
                  <DashboardContent
                    role={role}
                    connection={connection}
                    app={app}
                    appId={appId}
                    tab={tab}
                    nav={nav}
                    onDeleteApp={onDeleteApp}
                    workspace={dashResponse.data.workspace}
                    showBilling={showBilling}
                  />
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      </div>
    </>
  );
}

export const TabContent = twel('div', 'flex flex-col max-w-2xl gap-4 p-4');

function mergeQueryParams(query: string) {
  const newQuery = new URLSearchParams(query);
  const currentQuery = new URLSearchParams(window.location.search);
  newQuery.forEach((value, key) => {
    currentQuery.set(key, value);
  });
  return Object.fromEntries(currentQuery);
}

// When navigating dash routes we want to persist query params containing
// things like the app id
function formatDashRoute(href: string) {
  const root = '/dash';
  if (!href.startsWith(root)) {
    return href;
  }

  const [pathName, queryString = ''] = href.split('?');
  const mergedQueryParams = mergeQueryParams(queryString);
  const mergedQueryString = Object.entries(mergedQueryParams)
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join('&');

  return `${pathName}?${mergedQueryString}`;
}

function formatDocsRoute(href: string) {
  const root = '/docs';

  if (!href.startsWith(root)) {
    return href;
  }

  const { app: appId } = Object.fromEntries(
    new URLSearchParams(window.location.search),
  );

  if (!appId) {
    return href;
  }

  const [pathName, hash] = href.split('#');

  if (hash) {
    return `${pathName}?app=${appId}#${hash}`;
  } else {
    return `${pathName}?app=${appId}`;
  }
}

function formatRouteParams(href: string) {
  return formatDashRoute(formatDocsRoute(href));
}

// Hook to fetch connection stats for the current app
function useAppConnectionStats(token: string, appId: string) {
  const [stats, setStats] = useState<AppStatsResponse | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!token || !appId) return;

    let cancel = false;

    const fetchConnectionStats = async () => {
      try {
        const data = await fetchAppStats(token, appId);
        if (cancel) return;

        setStats(data);
        setError(null);
      } catch (err) {
        if (cancel) return;
        setStats(null);
        setError(err as Error);
      }
    };

    fetchConnectionStats();

    // Refresh every 5 seconds
    const interval = setInterval(fetchConnectionStats, 5000);

    return () => {
      cancel = true;
      clearInterval(interval);
    };
  }, [token, appId]);

  const isLoading = stats === null && error === null;

  return { stats, isLoading, error };
}

export function HomeButton({
  href,
  title,
  children,
  onClick,
  target,
}: {
  href: string;
  title: string;
  children: React.ReactNode;
  onClick?: () => void;
  target?: string;
}) {
  // SidekickDB: the stock item, drawn as the link itself (Solid Glass's
  // outline item is the thinnest pane). Solid Glass's rule for that pane
  // sets its background, border and shadow over the item's own hover and
  // focus ring, so the hover is a tint laid over the pane as an image and
  // the focus is an outline.
  return (
    <Item
      variant="outline"
      className="focus-visible:outline-foreground p-4 hover:bg-[linear-gradient(var(--hover),var(--hover))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid"
      render={
        <NextLink
          href={formatRouteParams(href)}
          target={target}
          rel={target === '_blank' ? 'noopener noreferrer' : undefined}
          onClick={onClick}
        />
      }
    >
      <ItemContent>
        <ItemTitle className="text-base font-bold">{title}</ItemTitle>
        <ItemDescription className="line-clamp-none">
          {children}
        </ItemDescription>
      </ItemContent>
    </Item>
  );
}

function Home({ app, token }: { app: SidekickApp; token: string }) {
  const { id: appId } = app;
  const posthog = usePostHog();
  const { stats, isLoading, error } = useAppConnectionStats(token, appId);
  const [hideAppId, setHideAppId] = useLocalStorage('hide_app_id', false);

  // Sort origins by connection count (highest to lowest)
  const sortedOrigins = stats?.origins
    ? Object.entries(stats.origins).sort(([, a], [, b]) => b - a)
    : [];
  const cliBackend = isSelfHosted
    ? { apiURI: config.apiURI, dashURI: window.location.origin }
    : undefined;

  return (
    <div className="max-w-2xl p-4 text-sm md:text-base">
      <div className="pb-10">
        <AppStart app={app} backend={cliBackend} />
      </div>

      <SectionHeading>Next Steps</SectionHeading>
      <div className="pt-1">
        Now that you have your app running, here's some helpful links on what to
        do next!
      </div>

      <div className="flex flex-col gap-4 pt-4 md:flex-row md:flex-wrap md:justify-center">
        <div className="md:w-[calc(50%-0.5rem)]">
          <HomeButton
            href="/docs"
            title="Read the Docs"
            target="_blank"
            onClick={() =>
              posthog.capture('getting_started_click', {
                action: 'read_docs',
                app_id: appId,
              })
            }
          >
            Jump into our docs to start learning how to use SidekickDB.
          </HomeButton>
        </div>
        {/* SidekickDB: no link to upstream's Discord. */}
      </div>

      {/* Your Public App ID Section */}
      <div className="mt-10">
        <SectionHeading>Your Public App ID</SectionHeading>
        <div className="pt-1">
          Use this App ID to connect to your database{' '}
          <a
            className="text-foreground underline hover:cursor-pointer"
            href="/docs/init"
            target="_blank"
          >
            via init
          </a>
          . This ID is safe to use in public-facing applications.
        </div>
        <div className="mt-4">
          <Copyable
            value={appId}
            size="large"
            hideValue={hideAppId}
            onChangeHideValue={() => setHideAppId(!hideAppId)}
          />
        </div>
      </div>

      {/* Connection Count Display */}
      <div className="mt-10">
        <SectionHeading>Your App Statistics</SectionHeading>
        {/* SidekickDB: a stock card, the origins a stock table in it. */}
        <Card className="mt-4">
          <CardContent>
            {isLoading ? (
              <div>Loading...</div>
            ) : error ? (
              <div>Error: {error.message}</div>
            ) : (
              <div className="inline-flex items-center space-x-2">
                <AnimatedCounter number={stats?.count || 0} height={38} />
                <div className="flex-1">sessions are connected right now</div>
              </div>
            )}
          </CardContent>

          {/* Origins List */}
          {!isLoading && !error && sortedOrigins.length > 0 && (
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-muted-foreground px-0">
                      Per Origin
                    </TableHead>
                    <TableHead className="text-muted-foreground px-0 text-right">
                      Sessions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedOrigins.map(([origin, count]) => {
                    const isLocalhost = origin.includes('localhost');
                    return (
                      <TableRow key={origin}>
                        <TableCell className="max-w-0 truncate px-0">
                          {isLocalhost ? (
                            origin
                          ) : (
                            <a
                              href={origin}
                              target="_blank"
                              rel="noreferrer"
                              className="text-blue-700 hover:underline dark:text-blue-300"
                            >
                              {origin}
                            </a>
                          )}
                        </TableCell>
                        <TableCell className="w-0 px-0 text-right">
                          <Badge variant="secondary">
                            {count.toLocaleString()}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}

// Dashboard content component that manages schema subscription
function DashboardContent({
  connection,
  app,
  appId,
  tab,
  nav,
  role,
  onDeleteApp,
  workspace,
  showBilling,
}: {
  connection: { db: SidekickReactClient };
  app: SidekickApp;
  appId: string;
  tab: string;
  role: Role;
  nav: (
    q: { s: string; app?: string; t?: string },
    opts?: { cb?: () => void; trackClick?: boolean },
  ) => void;
  onDeleteApp: (app: SidekickApp) => void;
  workspace: Workspace;
  showBilling: boolean;
}) {
  // Subscribe to schema changes at the dashboard level
  const schemaData = useSchemaQuery(connection.db);
  const token = useContext(TokenContext)!;

  return (
    <>
      {tab === 'home' ? (
        <Home app={app} token={token} />
      ) : tab === 'explorer' ? (
        <ExplorerTab
          appId={appId}
          db={connection.db}
          namespaces={schemaData.namespaces}
        />
      ) : tab === 'schema' ? (
        <Schema attrs={schemaData.attrs} />
      ) : tab === 'repl' ? (
        <QueryInspector
          className="w-full flex-1"
          appId={appId}
          db={connection.db}
          namespaces={schemaData.namespaces}
          attrs={schemaData.attrs}
        />
      ) : tab === 'sandbox' ? (
        <Sandbox
          key={appId}
          app={app}
          db={connection.db}
          attrs={schemaData.attrs}
          namespaces={schemaData.namespaces}
        />
      ) : tab === 'perms' ? (
        <Perms
          app={app}
          db={connection.db}
          namespaces={schemaData.namespaces}
        />
      ) : tab === 'auth' ? (
        <AppAuth app={app} key={app.id} nav={nav} />
      ) : tab === 'webhooks' ? (
        <Webhooks app={app} namespaces={schemaData.namespaces} />
      ) : tab === 'backups' ? (
        <Backups app={app} />
      ) : tab === 'admin' && isMinRole('admin', role) ? (
        <Admin
          role={role}
          app={app}
          onDelete={() => onDeleteApp(app)}
          nav={nav}
          workspace={workspace}
        />
      ) : tab === 'billing' &&
        showBilling &&
        isMinRole('collaborator', role) ? (
        <Billing appId={appId} />
      ) : tab === 'oauth-apps' ? (
        <OAuthApps appId={appId} />
      ) : null}
    </>
  );
}

function ExplorerTab({
  db,
  appId,
  namespaces,
}: {
  db: SidekickReactClient;
  appId: string;
  namespaces: SchemaNamespace[] | null;
}) {
  const { darkMode } = useDarkMode();

  const [explorerState, setExplorerState] = useExplorerState();

  return (
    <>
      <div className="flex flex-1 flex-col overflow-hidden">
        <NewExplorer
          useShadowDOM={false}
          setExplorerState={setExplorerState}
          explorerState={explorerState}
          apiURI={config.apiURI}
          websocketURI={config.websocketURI}
          darkMode={darkMode}
          appId={appId}
          adminToken={db.core._reactor.config.__adminToken}
        />
      </div>
    </>
  );
}

function AppCombobox({
  apps,
  appId,
  nav,
  tab,
}: {
  apps: SidekickApp[];
  nav: (
    p: { s: string; t?: string; app?: string },
    opts?: { cb?: () => void; trackClick?: boolean },
  ) => void;
  appId: string;
  tab: MainTabId;
}) {
  const currentApp = apps.find((a) => a.id === appId) || null;
  const [appQuery, setAppQuery] = useState('');
  const [pinnedIds, setPinnedIds] = useState(() =>
    getPinnedAppIds(localStorage.getItem('workspace')),
  );
  const comboboxInputRef = useRef<HTMLInputElement | null>(null);

  const filteredApps = appQuery
    ? apps.filter((a) => a.title.toLowerCase().includes(appQuery))
    : apps;

  const sortedApps = filteredApps.toSorted((a, b) => {
    const aPinned = pinnedIds.has(a.id);
    const bPinned = pinnedIds.has(b.id);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return titleComparator(a, b);
  });

  const firstUnpinnedIndex = sortedApps.findIndex((a) => !pinnedIds.has(a.id));
  const hasPinnedAndUnpinned =
    firstUnpinnedIndex > 0 && firstUnpinnedIndex < sortedApps.length;

  // SidekickDB: a Base UI combobox. The list is filtered here (filter={null}),
  // and only what the user types filters it, not the label of the app picked.
  return (
    <Combobox<SidekickApp>
      items={sortedApps}
      filter={null}
      value={currentApp}
      itemToStringLabel={(app) => app.title}
      // The hidden form input holds the id, not the whole app (and its
      // admin token).
      itemToStringValue={(app) => app.id}
      isItemEqualToValue={(a, b) => a.id === b.id}
      onValueChange={(app) => {
        if (!app) {
          return;
        }
        setAppQuery('');
        nav(
          { s: 'main', app: app.id, t: tab },
          {
            cb: () =>
              comboboxInputRef.current && comboboxInputRef.current.blur(),
          },
        );
      }}
      onInputValueChange={(value, details) =>
        setAppQuery(details.reason === 'input-change' ? value : '')
      }
      onOpenChange={(open) => !open && setAppQuery('')}
    >
      <ComboboxInput
        ref={comboboxInputRef}
        aria-label="App"
        className="w-[35vw] min-w-0 md:w-56"
      />
      <ComboboxContent className="md:min-w-(--anchor-width)">
        <ComboboxList>
          {sortedApps.map((app, i) => {
            const isPinned = pinnedIds.has(app.id);
            return (
              <Fragment key={app.id}>
                {hasPinnedAndUnpinned && i === firstUnpinnedIndex && (
                  <ComboboxSeparator />
                )}
                <ComboboxItem value={app} className="group/item pr-2">
                  <span className="flex-1 truncate">{app.title}</span>
                  <button
                    className={clsx(
                      'flex-none',
                      isPinned
                        ? 'text-yellow-500 dark:text-yellow-400'
                        : 'text-muted-foreground opacity-0 group-data-highlighted/item:opacity-100',
                    )}
                    // Keep the press from choosing the item or closing the list.
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const wsId = localStorage.getItem('workspace');
                      togglePinnedApp(app.id, wsId);
                      setPinnedIds(getPinnedAppIds(wsId));
                    }}
                    title={isPinned ? 'Unpin app' : 'Pin app to top'}
                  >
                    <StarIcon
                      className={clsx('size-3.5', isPinned && 'fill-current')}
                    />
                  </button>
                </ComboboxItem>
              </Fragment>
            );
          })}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

function Nav({
  apps,
  nav,
  appId,
  tab,
  availableTabs,
}: {
  apps?: SidekickApp[];
  nav: (
    p: { s?: string; t?: string; app?: string },
    opts?: { cb?: () => void; trackClick?: boolean },
  ) => void;
  appId: string;
  tab: MainTabId | UserSettingsTabId;
  availableTabs: TabItem[];
  screen: string;
}) {
  const showAppNav = apps;

  // SidekickDB: the stock SidebarProvider toggles the sidebar on Ctrl/Cmd+B
  // from a keydown listener on window, and prevents the key's default
  // everywhere on the page. This sidebar cannot collapse, so the key is
  // stopped on document, after the page's own handlers (an editor's bold)
  // have seen it and before it reaches window; its default is left alone.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const keepShortcut = (e: KeyboardEvent) => {
      if (e.key === 'b' && (e.metaKey || e.ctrlKey)) e.stopPropagation();
    };
    document.addEventListener('keydown', keepShortcut);
    return () => document.removeEventListener('keydown', keepShortcut);
  }, []);

  return (
    <>
      {showAppNav ? (
        <>
          {createPortal(
            <AppCombobox
              apps={apps}
              appId={appId}
              nav={nav}
              tab={tab as MainTabId}
            />,
            document.getElementById('left-top-bar')!,
          )}
        </>
      ) : null}
      {/* SidekickDB: the app's tabs as the stock sidebar on desktop; phones
          get the tab bar above the content instead. */}
      <SidebarProvider
        className="hidden min-h-0 w-auto md:flex"
        style={{ '--sidebar-width': '12rem' } as React.CSSProperties}
      >
        <Sidebar collapsible="none" className="border-sidebar-border border-r">
          <SidebarContent>
            <SidebarGroup>
              <SidebarMenu className="gap-0.5">
                {availableTabs.map((t) => (
                  <SidebarMenuItem key={t.id}>
                    <SidebarMenuButton
                      isActive={t.id === tab}
                      onClick={() => nav({ t: t.id }, { trackClick: true })}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                      {t.id === 'docs' && <ExternalLinkIcon />}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
      </SidebarProvider>
    </>
  );
}

export function FullscreenErrorMessage({ message }: { message: string }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-2">
      <div className="rounded-sm bg-red-100 p-4 text-red-700">{message}</div>
    </div>
  );
}
