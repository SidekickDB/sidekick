import React, { useCallback, useContext, useEffect, useState } from 'react';
import config from '@/lib/config';
import { jsonFetch } from '@/lib/fetch';
// SidekickDB: on the dashboard's shadcn parts and colour tokens (Solid Glass).
import {
  Button,
  cn,
  Content,
  IconButton,
  SectionHeading,
} from '@/components/dash/ui';
import { TokenContext } from '@/lib/contexts';
import { errorToast } from '@/lib/toast';
import { AppLogo } from './OAuthApps';
import { RefreshCwIcon } from 'lucide-react';

type OAuthApp = {
  id: string;
  name: string;
  logo: string;
  homePage: string;
  privacyPolicyLink: string;
  tosLink: string;
};

async function fetchOAuthApps(token: string): Promise<OAuthApp[]> {
  console.log('fetch apps');

  const data = await jsonFetch(`${config.apiURI}/dash/user/oauth_apps`, {
    method: 'GET',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
  });
  return data.oauthApps;
}

async function revokeOAuthApp(
  token: string,
  oauthAppId: string,
): Promise<OAuthApp[]> {
  const data = await jsonFetch(
    `${config.apiURI}/dash/user/oauth_apps/revoke_access`,
    {
      body: JSON.stringify({ oauthAppId }),
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
    },
  );

  return data.oauthApps;
}

function useOAuthApps(
  token: string,
): [
  OAuthApp[],
  boolean,
  any,
  () => Promise<void>,
  (id: string) => Promise<void>,
] {
  const [isLoading, setIsLoading] = useState(true);
  const [oAuthApps, setOAuthApps] = useState<OAuthApp[]>([]);
  const [error, setError] = useState<any | null>(null);

  const refresh = useCallback(async () => {
    if (!token) {
      return;
    }

    try {
      setIsLoading(true);
      setError(null);

      const results = await fetchOAuthApps(token);
      console.log('results', results);
      setOAuthApps(results);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  const revoke = useCallback(
    async (id: string) => {
      if (!token) {
        return;
      }
      const results = await revokeOAuthApp(token, id);
      setOAuthApps(results);
    },
    [token],
  );

  useEffect(() => {
    refresh();
  }, [refresh, token]);

  return [oAuthApps, isLoading, error, refresh, revoke];
}

export default function OAuthAppsTab({ className }: { className?: string }) {
  const authToken = useContext(TokenContext);
  const [oAuthApps, isLoading, error, refresh, revoke] =
    useOAuthApps(authToken);

  const handleRevokeAccess = async ({
    name,
    id,
  }: {
    name: string;
    id: string;
  }) => {
    if (!confirm(`Are you sure you want to revoke access to ${name}?`)) {
      return;
    }

    try {
      await revoke(id);
    } catch (err: any) {
      console.error('Failed to revoke access:', err);
      errorToast(`Failed to revoke access: ${err.body.message}`);
    }
  };
  return (
    <div className={cn('flex max-w-2xl flex-1 flex-col p-4', className)}>
      <div className="flex flex-row items-center gap-4 pb-4">
        <SectionHeading className="font-bold">
          Authorized OAuth Apps
        </SectionHeading>
        <IconButton
          icon={<RefreshCwIcon />}
          label="Refresh"
          onClick={refresh}
        />
      </div>
      {error ? <div>{error.message}</div> : null}
      <Content className="text-muted-foreground">
        <p>
          Below are any OAuth apps that you have granted access to your
          SidekickDB Account.
        </p>
      </Content>
      <div className="mt-4 space-y-4">
        {(oAuthApps || []).map(
          ({ id, name, logo, homePage, privacyPolicyLink, tosLink }) => (
            <div className="group flex flex-row items-center gap-4 dark:text-white">
              <div key={id} className="flex h-full">
                <AppLogo app={{ appLogo: logo, appName: name }} />
              </div>
              <Content>
                <p>
                  {homePage ? (
                    <a
                      href={homePage}
                      target="_blank"
                      className="dark:text-white"
                      rel="noopener noreferrer"
                    >
                      {name}
                    </a>
                  ) : (
                    name
                  )}
                  <span>
                    {tosLink || privacyPolicyLink ? (
                      <>
                        <br />
                        <span className="text-xs">
                          {tosLink ? (
                            <a
                              href={tosLink}
                              target="_blank"
                              className="dark:text-white"
                              rel="noopener noreferrer"
                            >
                              Terms of Service
                            </a>
                          ) : null}{' '}
                          {privacyPolicyLink ? (
                            <a
                              href={privacyPolicyLink}
                              target="_blank"
                              className="dark:text-white"
                              rel="noopener noreferrer"
                            >
                              Privacy Policy
                            </a>
                          ) : null}
                        </span>
                      </>
                    ) : null}
                  </span>
                </p>
              </Content>
              <Button
                // SidekickDB: the button lays out as a flex box.
                className="dark:text-destructive ml-4 hidden text-sm text-red-800 group-hover:inline-flex"
                variant="destructive"
                onClick={() => handleRevokeAccess({ id, name })}
              >
                Revoke access
              </Button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
