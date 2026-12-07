import {
  ActionButton,
  Button,
  Dialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Select,
  useDialog,
} from '@/components/dash/ui';
import config from '@/lib/config';
import { TokenContext } from '@/lib/contexts';
import { jsonFetch } from '@/lib/fetch';
import { OrgWorkspace } from '@/lib/hooks/useWorkspace';
import { getAssignableRoles } from '@/lib/orgRoles';
import { errorToast } from '@/lib/toast';
import { isMinRole, Role } from '@/pages/dash';
import {
  EllipsisIcon,
  LockOpenIcon,
  LogOutIcon,
  UserMinusIcon,
} from 'lucide-react';
import { useContext, useState } from 'react';
import { useFetchedDash } from '../MainDashLayout';

interface Member {
  id: string;
  email: string;
  role: Role;
}

interface MemberMenuProps {
  member: Member;
}

const getNiceNameForRole = (role: Role) => {
  const names: Record<Role, string> = {
    admin: 'Admin',
    'app-member': 'App Member', // filtered out
    collaborator: 'Collaborator',
    owner: 'Owner',
  };
  return names[role];
};

export const MemberMenu = ({ member }: MemberMenuProps) => {
  const deleteDialog = useDialog();
  const changeRoleDialog = useDialog();
  const leaveOrgDialog = useDialog();
  const [newRole, setNewRole] = useState(member.role);
  const token = useContext(TokenContext);
  const dash = useFetchedDash();
  const org = dash.data.workspace as OrgWorkspace;
  const myEmail = dash.data.user.email;

  const myRole = org.org.role as Role;

  const assignableRoles = getAssignableRoles({
    myRole: myRole,
    theirRole: member.role,
  });

  const handleChangeRole = async () => {
    try {
      await dash.optimisticUpdateWorkspace(
        jsonFetch(`${config.apiURI}/dash/orgs/${org.id}/members/update`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          method: 'POST',
          body: JSON.stringify({
            id: member.id,
            role: newRole,
          }),
        }),
        (prev) => {
          // should never be true
          if (prev.type === 'personal') {
            return prev;
          }

          prev.members = prev.members.map((m) => {
            if (m.id === member.id) {
              return { ...m, role: newRole };
            }
            return m;
          });
        },
      );
      changeRoleDialog.onClose();
    } catch (err: any) {
      if (err.body.message) {
        errorToast(err.body.message);
      } else {
        errorToast("There was an error changing the user's role.");
      }
    }
  };

  const handleRemoveMember = (memberId: string) => {
    return dash.optimisticUpdateWorkspace(
      fetch(
        `${config.apiURI}/dash/orgs/${
          dash.data.currentWorkspaceId
        }/members/remove`,
        {
          body: JSON.stringify({
            id: memberId,
            'org-id': dash.data.currentWorkspaceId,
          }),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          method: 'DELETE',
        },
      ),
      (workspace) => {
        if (workspace.type === 'personal') {
          return workspace;
        }
        deleteDialog.onClose();
        workspace.members = workspace.members.filter((m) => m.id !== member.id);
        return workspace;
      },
    );
  };

  return (
    <>
      {/* SidekickDB: the stock menu; an item opens its dialog with onClick, so
          the dialog takes focus and gives it back to the trigger. */}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="subtle"
              size="mini"
              aria-label={`Actions for ${member.email}`}
              className="text-muted-foreground w-7 px-0"
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          {member.email === myEmail ? (
            <DropdownMenuItem
              variant="destructive"
              disabled={org.members.length === 1}
              onClick={() => leaveOrgDialog.onOpen()}
            >
              <LogOutIcon />
              Leave Organization
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              variant="destructive"
              disabled={!isMinRole('admin', myRole)}
              onClick={() => deleteDialog.onOpen()}
            >
              <UserMinusIcon />
              Remove Member
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            disabled={assignableRoles.length === 0}
            onClick={() => changeRoleDialog.onOpen()}
          >
            <LockOpenIcon />
            Change Role
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        title="Remove Member"
        open={deleteDialog.open}
        onClose={deleteDialog.onClose}
      >
        <div className="flex flex-col gap-4">
          <h5 className="flex items-center text-lg font-bold">Remove Member</h5>

          <p>
            Are you sure you want to remove <strong>{member.email}</strong> from
            this organization?
          </p>

          <ActionButton
            type="submit"
            variant="destructive"
            label="Remove Member"
            submitLabel="Removing..."
            successMessage="Member removed!"
            errorMessage="Failed to remove member."
            onClick={() => handleRemoveMember(member.id)}
          />
        </div>
      </Dialog>
      <Dialog
        title="Confirm Leave Org"
        open={leaveOrgDialog.open}
        onClose={leaveOrgDialog.onClose}
      >
        <div className="flex flex-col gap-4">
          <h5 className="flex items-center text-lg font-bold">
            Leave Organization
          </h5>

          <p>
            Are you sure you want to leave <strong>{org.org.title}</strong>?
          </p>

          <ActionButton
            type="submit"
            variant="destructive"
            label="Leave Organization"
            submitLabel="Removing..."
            successMessage="Member removed!"
            errorMessage="Failed to remove member."
            onClick={() => handleRemoveMember(member.id)}
          />
        </div>
      </Dialog>
      {/* SidekickDB: sm: so it wins over the dialog's own sm:max-w-xl. */}
      <Dialog
        title="Change Role"
        className="sm:max-w-[400px]"
        open={changeRoleDialog.open}
        onClose={changeRoleDialog.onClose}
      >
        <div className="flex flex-col gap-4">
          <h5 className="flex items-center text-lg font-bold">Change Role</h5>
          <div>
            Select the new role for <strong>{member.email}</strong>
          </div>

          <Select
            value={newRole}
            onChange={(option) => setNewRole(option!.value)}
            options={assignableRoles.map((role) => ({
              value: role,
              label: getNiceNameForRole(role),
            }))}
          ></Select>
          <Button onClick={() => handleChangeRole()}>Save</Button>
        </div>
      </Dialog>
    </>
  );
};
