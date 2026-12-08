import { useReadyRouter } from '@/components/clientOnlyPage';
import { useFetchedDash } from '../MainDashLayout';
import {
  Badge,
  Button,
  Content,
  SubsectionHeading,
  useDialog,
} from '@/components/dash/ui';
import { InviteToOrgDialog } from './InviteToOrgDialog';
import { isMinRole, Role } from '@/pages/dash';
import config, { isSelfHosted } from '@/lib/config';
import { useAuthedFetch, useAuthToken } from '@/lib/auth';
import { MemberMenu } from './MemberMenu';
import { useOrgPaid } from '@/lib/hooks/useOrgPaid';
import { ActivateSelfHostedPlanButton } from '../ActivateSelfHostedPlan';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/dash/ui/legacy';
import {
  ArrowUturnLeftIcon,
  EllipsisHorizontalIcon,
} from '@heroicons/react/24/solid';
import Link from 'next/link';

const READABLE_ROLES: Record<string, string> = {
  admin: 'Admin',
  collaborator: 'Collaborator',
  owner: 'Owner',
};

export const Members = () => {
  const dashResponse = useFetchedDash();
  const router = useReadyRouter();
  const org = dashResponse.data.workspace;

  const paid = useOrgPaid();

  const canAddMembers = paid;
  // SidekickDB: the included plan can be activated only when the server says
  // so (not when its Stripe billing is on); until it has answered, neither
  // action is shown. Asked only when self-hosted, under the org page's own key.
  const billing = useAuthedFetch<{ 'self-hosted-plan-enabled': boolean }>(
    isSelfHosted
      ? `${config.apiURI}/dash/orgs/${dashResponse.data.currentWorkspaceId}/billing`
      : '',
  );
  const canActivatePlan =
    isSelfHosted && billing.data?.['self-hosted-plan-enabled'] === true;
  const planLoading = isSelfHosted && billing.isLoading && !billing.error;
  const paidOnlyInvite = !isSelfHosted || (!planLoading && !canActivatePlan);

  const dialog = useDialog();
  const token = useAuthToken();

  const revoke = async (inviteId: string) => {
    console.log('Revoking invite...', inviteId);
    if (org.type === 'personal') {
      throw new Error('Cannot revoke invite from personal workspace');
    }
    const responsePromise = fetch(
      `${config.apiURI}/dash/orgs/${org.id}/invite/revoke`,
      {
        body: JSON.stringify({ 'invite-id': inviteId, 'org-id': org.id }),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        method: 'DELETE',
      },
    );

    dashResponse.optimisticUpdateWorkspace(responsePromise, (workspace) => {
      if (workspace.type === 'personal') {
        throw new Error('Cannot revoke invite from personal workspace');
      }
      const updatedWorkspace = { ...workspace };
      updatedWorkspace.invites = workspace.invites.filter(
        (invite) => invite.id !== inviteId,
      );
      return updatedWorkspace;
    });
    const result = await responsePromise;
    if (!result.ok) {
      throw new Error('Failed to revoke invite');
    }
  };

  if (
    dashResponse.data.currentWorkspaceId === 'personal' ||
    org.type === 'personal'
  ) {
    router.replace('/dash');
    return;
  }

  const invites = org.invites.filter(
    (invite) => invite.status !== 'accepted' && invite.status !== 'revoked',
  );
  const myRole = org.org.role as Role;
  const myEmail = dashResponse.data.user.email;

  return (
    <div className="">
      <div className="flex items-end justify-between py-2">
        <SubsectionHeading>Current Members</SubsectionHeading>
        {/* With billing off, a self-hosted dashboard has no billing tab to activate the plan from. */}
        {isMinRole('admin', myRole) && canActivatePlan && !canAddMembers && (
          <ActivateSelfHostedPlanButton
            target={{ type: 'org', orgId: org.id }}
          />
        )}
        {isMinRole('admin', myRole) && (canAddMembers || paidOnlyInvite) && (
          <Tooltip>
            {/* SidekickDB: a span trigger, so the button is not nested in
                another button and the tooltip opens while it is disabled. */}
            <TooltipTrigger asChild>
              <span tabIndex={canAddMembers ? undefined : 0}>
                <Button
                  disabled={!canAddMembers}
                  onClick={() => dialog.onOpen()}
                  size="mini"
                >
                  Invite
                </Button>
              </span>
            </TooltipTrigger>
            {!canAddMembers && (
              <TooltipContent>
                Invitations are only available for paid orgs
              </TooltipContent>
            )}
          </Tooltip>
        )}
      </div>
      <InviteToOrgDialog dialog={dialog} />
      <div className="divide-y rounded-xs border bg-white dark:divide-neutral-700 dark:border-neutral-700 dark:bg-neutral-800">
        {org.members.map((member) => (
          <div
            className="flex w-full items-center justify-between gap-2 rounded-xs p-2 transition-colors hover:bg-gray-50 dark:hover:bg-neutral-700/40"
            key={member.id}
          >
            <div className="flex items-center gap-3">
              {member.email}
              {member.email === myEmail && <Badge>Me</Badge>}
            </div>
            <div className="flex items-center gap-3">
              <div className="text-sm">{READABLE_ROLES[member.role]}</div>
              <MemberMenu member={member} />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6">
        <SubsectionHeading>Pending Invites</SubsectionHeading>
        {invites.length === 0 ? (
          <div className="w-full py-8 text-center text-sm opacity-50">
            No pending invites
          </div>
        ) : (
          <div className="divide-y border bg-white dark:border-neutral-700 dark:bg-neutral-800">
            {invites.map((invite) => (
              <div
                className="flex w-full items-center justify-between gap-2 p-2 transition-colors hover:bg-gray-50 dark:hover:bg-neutral-700/40"
                key={invite.id}
              >
                <div>{invite.email}</div>
                <DropdownMenu>
                  <DropdownMenuTrigger>
                    <EllipsisHorizontalIcon opacity={'50%'} width={20} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem>
                      <button
                        type="button"
                        onClick={() => {
                          revoke(invite.id);
                        }}
                        className="flex gap-2"
                      >
                        <ArrowUturnLeftIcon width={14} />
                        Revoke Invite
                      </button>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
