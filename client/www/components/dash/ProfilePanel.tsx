import {
  Building2Icon,
  BuildingIcon,
  ChevronDownIcon,
  SettingsIcon,
  UserCogIcon,
  UserIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useReadyRouter } from '../clientOnlyPage';
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useDialog,
} from '@/components/dash/ui';
import { useFetchedDash } from './MainDashLayout';
import { CreateOrgModal } from './org-management/CreateOrgModal';
import { useFlag } from '@/lib/hooks/useFlag';

// SidekickDB: rows of the workspace popover. The chosen workspace wears Solid
// Glass's state pane (glass-chosen).
const rowClass = (chosen: boolean) =>
  cn(
    'hover:bg-accent flex w-full items-center justify-between gap-2 rounded-md text-left',
    chosen && 'glass-chosen',
  );
const iconLinkClass =
  'text-muted-foreground hover:bg-accent hover:text-foreground rounded-md p-2.5 transition-colors';

export const ProfilePanel = () => {
  const dashResponse = useFetchedDash();
  const router = useReadyRouter();
  // SidekickDB: controlled, so the popover closes when a link in it is
  // followed (a Base UI popover stays open on a link click).
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const email = dashResponse.data.user.email;

  const useCreateOrg = useFlag('createOrgs');

  const displayName =
    dashResponse.data.workspace.type === 'personal'
      ? email
      : dashResponse.data.workspace.org.title;

  const createOrgDialog = useDialog();

  const displayIcon =
    dashResponse.data.workspace.type === 'personal' ? (
      <UserIcon className="text-muted-foreground size-4" />
    ) : (
      <BuildingIcon className="text-muted-foreground size-4" />
    );

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="secondary"
              size="mini"
              className="max-w-[60vw] justify-between gap-4 md:max-w-none"
            />
          }
        >
          <span className="flex min-w-0 items-center gap-2">
            {displayIcon}
            <span className="truncate">{displayName}</span>
          </span>
          <ChevronDownIcon className="size-4" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-auto min-w-[300px] gap-1 p-1"
        >
          <div
            className={rowClass(
              dashResponse.data.currentWorkspaceId === 'personal',
            )}
          >
            <button
              onClick={async () => {
                dashResponse.setWorkspace('personal');
                router.push('/dash');
                close();
              }}
              className="grow px-2 py-2 text-left"
            >
              <div className="flex items-center gap-2 text-sm">
                <UserIcon className="ml-1 size-4" />
                {email}
              </div>
            </button>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Link
                    href="/dash/user-settings"
                    aria-label="User Settings"
                    onClick={close}
                    className={iconLinkClass}
                  />
                }
              >
                <UserCogIcon className="size-4" />
              </TooltipTrigger>
              <TooltipContent side="right">User Settings</TooltipContent>
            </Tooltip>
          </div>
          {dashResponse.data.superuser && (
            <Link
              href="/intern/deployment-settings"
              onClick={close}
              className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm"
            >
              <SettingsIcon className="size-4" />
              Deployment Settings
            </Link>
          )}
          {dashResponse.data.orgs?.map((org) => (
            <div
              className={rowClass(
                dashResponse.data.currentWorkspaceId === org.id,
              )}
              key={org.id}
            >
              <button
                onClick={() => {
                  dashResponse.setWorkspace(org.id);
                  router.push({
                    pathname: '/dash',
                    query: { org: org.id },
                  });
                  close();
                }}
                className="grow px-2 py-2 text-left"
              >
                <div className="flex items-center gap-2 text-sm">
                  {org.paid ? (
                    <Building2Icon className="ml-1 size-4" />
                  ) : (
                    <BuildingIcon className="ml-1 size-4" />
                  )}
                  {org.title}
                </div>
              </button>

              {org.role !== 'app-member' && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Link
                        href="/dash/org"
                        aria-label="Organization Settings"
                        onClick={() => {
                          dashResponse.setWorkspace(org.id);
                          close();
                        }}
                        className={iconLinkClass}
                      />
                    }
                  >
                    <SettingsIcon className="size-4" />
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    Organization Settings
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          ))}
          {useCreateOrg && (
            <div>
              <Button
                onClick={() => {
                  close();
                  createOrgDialog.onOpen();
                }}
                variant="secondary"
                className="w-full justify-start px-2"
              >
                Create Org
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      <CreateOrgModal dialog={createOrgDialog} />
    </>
  );
};
