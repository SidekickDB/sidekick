import { useReadyRouter } from '@/components/clientOnlyPage';
import { useFetchedDash } from '../MainDashLayout';
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SubsectionHeading,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useDialog,
} from '@/components/dash/ui';
import { InviteToOrgDialog } from './InviteToOrgDialog';
import { isMinRole, Role } from '@/pages/dash';
import config, { isSelfHosted } from '@/lib/config';
import { useAuthedFetch, useAuthToken } from '@/lib/auth';
import { MemberMenu } from './MemberMenu';
import { useOrgPaid } from '@/lib/hooks/useOrgPaid';
import { ActivateSelfHostedPlanButton } from '../ActivateSelfHostedPlan';
import { EllipsisIcon, Undo2Icon } from 'lucide-react';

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
            <TooltipTrigger
              render={<span tabIndex={canAddMembers ? undefined : 0} />}
            >
              <Button
                disabled={!canAddMembers}
                onClick={() => dialog.onOpen()}
                size="mini"
              >
                Invite
              </Button>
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
      {/* SidekickDB: stock cards, tables and menus (Solid Glass). */}
      <Card className="py-0">
        <Table>
          <TableBody>
            {org.members.map((member) => (
              <TableRow key={member.id}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    {member.email}
                    {member.email === myEmail && <Badge>Me</Badge>}
                  </div>
                </TableCell>
                <TableCell className="w-0">
                  <div className="flex items-center justify-end gap-3">
                    <div>{READABLE_ROLES[member.role]}</div>
                    <MemberMenu member={member} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <div className="mt-6">
        <SubsectionHeading>Pending Invites</SubsectionHeading>
        {invites.length === 0 ? (
          <div className="text-muted-foreground w-full py-8 text-center text-sm">
            No pending invites
          </div>
        ) : (
          <Card className="mt-2 py-0">
            <Table>
              <TableBody>
                {invites.map((invite) => (
                  <TableRow key={invite.id}>
                    <TableCell>{invite.email}</TableCell>
                    <TableCell className="w-0">
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="subtle"
                              size="mini"
                              aria-label={`Actions for the invite to ${invite.email}`}
                              className="text-muted-foreground w-7 px-0"
                            />
                          }
                        >
                          <EllipsisIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-auto">
                          <DropdownMenuItem
                            onClick={() => {
                              revoke(invite.id);
                            }}
                          >
                            <Undo2Icon />
                            Revoke Invite
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </div>
    </div>
  );
};
