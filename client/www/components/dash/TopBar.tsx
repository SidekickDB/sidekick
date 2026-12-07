import { ExternalLinkIcon, MailIcon, PlusIcon } from 'lucide-react';
import { buttonVariants } from '@/components/dash/ui';
import { ProfilePanel } from './ProfilePanel';
import Link from 'next/link';
import { useFetchedDash } from './MainDashLayout';
import { DarkModeToggle } from './DarkModeToggle';
import { useReadyRouter } from '../clientOnlyPage';
import useLocalStorage from '@/lib/hooks/useLocalStorage';
import { getRole, isMinRole } from '@/pages/dash';

export const TopBar: React.FC<{}> = () => {
  const dash = useFetchedDash();
  const router = useReadyRouter();
  const appId = router.query.app as string | undefined;
  const app = appId ? dash.data.apps.find((a) => a.id === appId) : undefined;
  // Use the workspace from the dash context
  const orgId =
    dash.data?.currentWorkspaceId !== 'personal'
      ? dash.data?.currentWorkspaceId
      : null;
  const docsUrl = orgId ? `/docs?org=${orgId}` : '/docs';

  const hasInvites = (dash.data.invites || []).length > 0;

  return (
    // SidekickDB: a Solid Glass sidebar pane along the top.
    <div className="bg-sidebar text-sidebar-foreground border-sidebar-border relative flex flex-col gap-2 border-b px-2 py-2 md:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-row items-center gap-2">
          <ProfilePanel />
          <div id="left-top-bar"></div>
        </div>
        <div className="flex items-center gap-4 md:gap-6">
          {hasInvites && (
            <Link className="ml-3" href={'/dash/user-settings?tab=invites'}>
              <div className="flex animate-bounce gap-2 text-sm">
                <MailIcon className="size-3.5" />
                Pending Invites ({(dash.data.invites || []).length})
              </div>
            </Link>
          )}
          <Link
            target="_blank"
            className="text-muted-foreground flex items-center gap-1 text-sm hover:underline"
            href={docsUrl}
          >
            Docs
            <ExternalLinkIcon className="size-4" />
          </Link>
          <DarkModeToggle />
          {/* SidekickDB: the link is the button, not a button inside a link. */}
          <Link
            href={'/dash/new'}
            data-slot="button"
            className={buttonVariants({ size: 'sm' })}
          >
            <PlusIcon /> New app
          </Link>
        </div>
      </div>
    </div>
  );
};
