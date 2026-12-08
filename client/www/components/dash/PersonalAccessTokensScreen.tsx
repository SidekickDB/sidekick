import React, { useCallback, useContext, useEffect, useState } from 'react';
import { ClipboardIcon, PlusIcon } from 'lucide-react';
import format from 'date-fns/format';
// SidekickDB: copy-to-clipboard instead of react-copy-to-clipboard, whose
// peer range ends at React 18.
import copy from 'copy-to-clipboard';

import config from '@/lib/config';
import { jsonFetch } from '@/lib/fetch';
// SidekickDB: on the dashboard's shadcn parts and colour tokens (Solid Glass).
import {
  ActionButton,
  ActionForm,
  Button,
  cn,
  Content,
  Copyable,
  Dialog,
  Label,
  SectionHeading,
  SubsectionHeading,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextInput,
} from '@/components/dash/ui';
import { TokenContext } from '@/lib/contexts';
import { errorToast, successToast } from '@/lib/toast';

type PersonalAccessToken = {
  id: string;
  name: string;
  created_at: number;
};

async function fetchPersonalAccessTokens(
  token: string,
): Promise<PersonalAccessToken[]> {
  const { data } = await jsonFetch(
    `${config.apiURI}/dash/personal_access_tokens`,
    {
      method: 'GET',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
    },
  );

  return data;
}

async function createPersonalAccessToken(
  token: string,
  name: string,
): Promise<PersonalAccessToken & { token: string }> {
  const { data } = await jsonFetch(
    `${config.apiURI}/dash/personal_access_tokens`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name }),
    },
  );

  return data;
}

async function deletePersonalAccessToken(
  token: string,
  personalAccessTokenId: string,
): Promise<any> {
  const { data } = await jsonFetch(
    `${config.apiURI}/dash/personal_access_tokens/${personalAccessTokenId}`,
    {
      method: 'DELETE',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
    },
  );

  return data;
}

function usePersonalAccessTokens(
  token: string,
): [PersonalAccessToken[], boolean, any, () => Promise<void>] {
  const [isLoading, setIsLoading] = useState(true);
  const [personalAccessTokens, setPersonalAccessTokens] = useState<
    PersonalAccessToken[]
  >([]);
  const [error, setError] = useState<any | null>(null);

  const refresh = useCallback(async () => {
    if (!token) {
      return;
    }

    try {
      setIsLoading(true);
      setError(null);

      const results = await fetchPersonalAccessTokens(token);

      setPersonalAccessTokens(results);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh, token]);

  return [personalAccessTokens, isLoading, error, refresh];
}

function CopyButton({ value }: { value: string }) {
  const [isCopied, setIsCopied] = useState(false);

  const handleClick = () => {
    copy(value);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2500);
  };

  return (
    <Button
      className="w-20"
      variant="secondary"
      size="mini"
      onClick={handleClick}
    >
      {!isCopied && <ClipboardIcon className="-ml-0.5" />}
      {isCopied ? 'Copied!' : 'Copy'}
    </Button>
  );
}

function CopyText({
  className,
  label,
  value,
}: {
  className?: string;
  label: string;
  value: string;
}) {
  const [isCopied, setIsCopied] = useState(false);

  const handleClick = () => {
    copy(value);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2500);
  };

  return (
    <button
      className={cn(className, isCopied ? 'opacity-60' : '')}
      onClick={handleClick}
    >
      {isCopied ? <span>Copied to clipboard!</span> : <span>{label}</span>}
    </button>
  );
}

function CopyTokenDialog({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  return (
    <Dialog title="Copy Token" open={Boolean(token)} onClose={onClose}>
      <SubsectionHeading>Copy your token</SubsectionHeading>
      <div className="mt-2 flex min-w-0 flex-col gap-2">
        <Content>
          <p>
            Copy and save your token somewhere safe. SidekickDB does not keep a
            copy of the token. You will have to generate a new token if this one
            is lost.
          </p>
        </Content>
        <div className="w-full max-w-full min-w-0 overflow-x-auto">
          <Copyable value={token} label="Token" defaultHidden={true} />
        </div>
      </div>
    </Dialog>
  );
}

export default function PersonalAccessTokensTab({
  className,
}: {
  className?: string;
}) {
  const authToken = useContext(TokenContext);
  const [
    personalAccessTokens = [],
    isLoadingPersonalAccessTokens,
    personalAccessTokensError,
    refreshPersonalAccessTokens,
  ] = usePersonalAccessTokens(authToken);
  const [isCreatingNewToken, setIsCreatingNewToken] = useState(false);
  const [newPersonalAccessTokenName, setNewPersonalAccessTokenName] =
    useState('Platform Token');
  const [newTokenValue, setNewTokenValue] = useState<string | null>(null);

  const handleGenerateNewToken = async () => {
    try {
      const token = await createPersonalAccessToken(
        authToken,
        newPersonalAccessTokenName,
      );
      await refreshPersonalAccessTokens();
      setIsCreatingNewToken(false);
      setNewPersonalAccessTokenName('');
      successToast(`Successfully generated "${newPersonalAccessTokenName}"`);
      setNewTokenValue(token.token);
    } catch (err: any) {
      console.error('Failed to create token:', err);
      errorToast(`Failed to create token: ${err.body.message}`);
    }
  };

  const handleDeleteToken = async (id: string) => {
    if (!confirm(`Are you sure you want to delete this token?`)) {
      return;
    }

    try {
      await deletePersonalAccessToken(authToken, id);
      await refreshPersonalAccessTokens();
    } catch (err: any) {
      console.error('Failed to delete:', err);
      errorToast(`Failed to delete: ${err.body.message}`);
    }
  };
  return (
    <div className={cn('mx-auto flex flex-1 flex-col', className)}>
      {newTokenValue ? (
        <CopyTokenDialog
          onClose={() => setNewTokenValue(null)}
          token={newTokenValue}
        />
      ) : null}
      <div className="flex flex-row items-center justify-between">
        <div className="pt-1 pb-4">
          <div className="prose text-foreground">
            <SectionHeading className="font-bold">
              Personal Access Tokens <sup className="text-sm">[BETA]</sup>
            </SectionHeading>
            <p>
              Welcome to the Platform Beta! You can create{' '}
              <code className="dark:bg-muted dark:text-foreground">
                Personal Access Tokens
              </code>{' '}
              here. <br />
              <a className="dark:text-foreground" href="/labs/platform_demo">
                Take a look at this guide
              </a>{' '}
              to see how to use the platform API, and create apps on demand!
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <Button
          variant="primary"
          size="mini"
          onClick={() => setIsCreatingNewToken(true)}
        >
          <PlusIcon />
          New access token
        </Button>
        <TokensTable
          tokens={personalAccessTokens}
          handleDeleteToken={handleDeleteToken}
        />
        <Dialog
          title="Create Token"
          open={isCreatingNewToken}
          onClose={() => setIsCreatingNewToken(false)}
        >
          <ActionForm className="max-w-2xl">
            <h5 className="flex text-lg font-bold">
              Create personal access token
            </h5>

            <div className="mt-4 flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <Label className="font-mono">Nickname</Label>
                </div>
                <TextInput
                  placeholder="My default token"
                  value={newPersonalAccessTokenName ?? ''}
                  onChange={setNewPersonalAccessTokenName}
                />
              </div>
            </div>
            <div className="mt-4 flex flex-row items-center justify-end gap-1">
              <div className="flex flex-row items-center gap-1">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsCreatingNewToken(false)}
                >
                  Close
                </Button>
                <ActionButton
                  type="submit"
                  variant="primary"
                  label="Create"
                  submitLabel="Creating..."
                  errorMessage="Failed to create token."
                  onClick={handleGenerateNewToken}
                />
              </div>
            </div>
          </ActionForm>
        </Dialog>
      </div>
    </div>
  );
}

export const TokensTable = ({
  tokens,
  handleDeleteToken,
}: {
  tokens: PersonalAccessToken[];
  handleDeleteToken: (id: string) => Promise<void>;
}) => {
  if (tokens.length === 0) {
    return (
      <div className="text-muted-foreground flex flex-col items-center justify-center py-8">
        <p className="text-sm">No personal access tokens created yet.</p>
      </div>
    );
  }

  return (
    <Table className="font-mono text-xs">
      <TableHeader>
        <TableRow>
          <TableHead className="px-4">Name</TableHead>
          <TableHead className="px-4">Created</TableHead>
          <TableHead className="px-4"></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tokens.map(({ id, name, created_at }) => (
          <TableRow key={id} className="group">
            <TableCell className="px-4">{name}</TableCell>
            <TableCell className="text-muted-foreground px-4">
              {format(new Date(created_at), 'MMM dd, h:mma')}
            </TableCell>
            <TableCell className="px-4">
              <div className="flex items-center gap-1">
                <Button
                  variant="destructive"
                  className="text-red-800 hover:text-red-900 dark:text-red-300 dark:hover:text-red-300"
                  size="mini"
                  onClick={() => handleDeleteToken(id)}
                >
                  Delete
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};
