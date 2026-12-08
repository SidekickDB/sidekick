import { ClientOnly, useReadyRouter } from '@/components/clientOnlyPage';
import { BackToAppsButton } from '@/components/dash/BackToAppsButton';
import {
  MainDashLayout,
  useFetchedDash,
} from '@/components/dash/MainDashLayout';
import { Members } from '@/components/dash/org-management/Members';
import { OrgBilling } from '@/components/dash/org-management/OrgBilling';
import { OrgManagePage } from '@/components/dash/org-management/OrgManagePage';
import { Badge, SmallCopyable, TabBar } from '@/components/dash/ui';
import { useAuthedFetch } from '@/lib/auth';
import { billingShown } from '@/lib/billing';
import config from '@/lib/config';
import Head from 'next/head';
import { parseAsStringEnum, useQueryState } from 'nuqs';
import { ReactElement } from 'react';
import { isMinRole, Role } from '.';
import { NextPageWithLayout } from '../_app';
import { capitalize } from 'lodash';
import useLocalStorage from '@/lib/hooks/useLocalStorage';
import { Building2Icon } from 'lucide-react';

// SidekickDB: the tabs a role sees; billing only where billing is shown.
export function orgTabsFor(myRole: Role, showBilling: boolean) {
  const tabs = [{ id: 'members', label: 'Members' }];
  if (showBilling && isMinRole('collaborator', myRole)) {
    tabs.push({ id: 'billing', label: 'Usage & Billing' });
  }
  if (isMinRole('admin', myRole)) {
    tabs.push({ id: 'manage', label: 'Manage' });
  }
  return tabs;
}

const OrgSettingsPage: NextPageWithLayout = () => {
  const fetchedDash = useFetchedDash();
  const router = useReadyRouter();

  const [queryTab, setTab] = useQueryState(
    'tab',
    parseAsStringEnum(['members', 'billing', 'manage']).withDefault('members'),
  );
  const org = fetchedDash.data.workspace;

  const [hideOrgId, setHideOrgId] = useLocalStorage('hide_org_id', false);

  const billingInfo = useAuthedFetch(
    `${config.apiURI}/dash/orgs/${fetchedDash.data.currentWorkspaceId}/billing`,
  );
  // SidekickDB: the billing tab is there only when billing is (lib/billing.ts).
  const showBilling = billingShown(billingInfo);
  const tab = queryTab === 'billing' && !showBilling ? 'members' : queryTab;

  if (
    fetchedDash.data.currentWorkspaceId === 'personal' ||
    org.type === 'personal'
  ) {
    router.replace('/dash');
    return;
  }

  const myRole = org.org.role as Role;

  if (!myRole) {
    throw new Error('User not found in organization');
  }

  const tabs = orgTabsFor(myRole, showBilling);

  return (
    <>
      <BackToAppsButton />
      {/* SidekickDB: token colours, lucide icon and the stock tabs (Solid Glass). */}
      <div className="border-border flex flex-col justify-between border-b px-3 py-2 md:flex-row md:gap-4">
        <div className="flex items-center gap-2">
          <h2 className="font-mono font-bold md:text-xl">
            <div className="flex items-center gap-4">
              <Building2Icon className="text-muted-foreground size-5" />
              <div className="text-lg font-bold">{org.org.title}</div>
            </div>
          </h2>
          {billingInfo.data && (
            <Badge>{billingInfo.data['subscription-name']} Plan</Badge>
          )}
        </div>
        <SmallCopyable
          size="normal"
          label="Org ID"
          value={org.org.id}
          hideValue={hideOrgId}
          onChangeHideValue={() => {
            setHideOrgId(!hideOrgId);
          }}
        />
      </div>

      <div className="mx-auto w-full max-w-[680px] overflow-scroll px-4 pt-6 lg:px-12">
        <TabBar
          className="mb-2"
          tabs={tabs}
          selectedId={tab}
          onSelect={(t) => setTab(t.id as 'members' | 'billing' | 'manage')}
        />
        {tab === 'members' && <Members />}
        {tab === 'manage' && <OrgManagePage />}
        {tab === 'billing' && <OrgBilling />}
      </div>
    </>
  );
};

OrgSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return (
    <ClientOnly>
      <Head>
        <title>SidekickDB - Organization Settings</title>
      </Head>
      <MainDashLayout>{page}</MainDashLayout>
    </ClientOnly>
  );
};

export default OrgSettingsPage;
