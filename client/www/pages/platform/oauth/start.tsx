import { asClientOnlyPage, useReadyRouter } from '@/components/clientOnlyPage';
import Auth from '@/components/dash/Auth';
import { AppLogo } from '@/components/dash/OAuthApps';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Content,
  FullscreenLoading,
} from '@/components/dash/ui';
import { useAuthToken } from '@/lib/auth';
import config from '@/lib/config';
import { messageFromSidekickError } from '@/lib/errors';
import { jsonFetch } from '@/lib/fetch';
import { SidekickIssue } from '@/lib/types';
import { useEffect, useRef, useState } from 'react';
// SidekickDB: the Solid Glass style, see the call below.
import { useSidekickGlass } from '@/lib/hooks/useSidekickGlass';
import {
  useDarkModeClass,
  useDarkModeSetting,
} from '@/components/dash/darkMode';

/*
  This is the page a SidekickDB user will see when a platform
  OAuth app wants them to grant access to their account.
*/

function InvalidRedirect({
  error,
  explanation,
}: {
  explanation: string;
  error?: unknown;
}) {
  const sidekickError = error
    ? messageFromSidekickError(error as SidekickIssue)
    : null;
  return (
    // SidekickDB: a Solid Glass card, like the login screen.
    <div className="text-foreground flex min-h-[100dvh] items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          {/* SidekickDB: plain-text name instead of upstream's logo. */}
          <span className="inline-flex items-center space-x-2">
            <span className="text-muted-foreground font-mono text-sm">
              SidekickDB
            </span>
          </span>
        </CardHeader>
        <CardContent>
          <Content>
            <p>
              It looks like you're trying to give an external service access to
              your SidekickDB account, but {explanation}.
            </p>
            {sidekickError ? (
              <p className="border-l-4 pl-2">{sidekickError}</p>
            ) : null}
            {/* SidekickDB: no link to upstream's Discord. */}
            <p>
              Please go back and try again, or contact your deployment
              administrator with details.
            </p>
          </Content>
        </CardContent>
      </Card>
    </div>
  );
}

const scopeDescriptions = [
  {
    description:
      'Read access to all of your SidekickDB apps, including schema and permission rules.',
    applies: (scopes: string[]) =>
      scopes.includes('apps-read') && !scopes.includes('apps-write'),
  },
  {
    description:
      'Read and write access to all of your SidekickDB apps, including schema and permission rules.',
    applies: (scopes: string[]) => scopes.includes('apps-write'),
  },
  {
    description: 'Create new apps in your SidekickDB account.',
    applies: (scopes: string[]) => scopes.includes('apps-write'),
  },
  {
    description: 'Query all of the data in any of your SidekickDB databases.',
    applies: (scopes: string[]) =>
      scopes.includes('data-read') || scopes.includes('data-write'),
  },
  {
    description:
      'Create, update, and delete data in any of your SidekickDB databases.',
    applies: (scopes: string[]) => scopes.includes('data-write'),
  },
  {
    description:
      'Download storage ($files) data from any of your SidekickDB databases.',
    applies: (scopes: string[]) =>
      scopes.includes('storage-read') || scopes.includes('storage-write'),
  },
  {
    description:
      'Upload, update, and delete storage ($files) data from any of your SidekickDB databases.',
    applies: (scopes: string[]) => scopes.includes('storage-write'),
  },
];

type ClaimResult = {
  appName: string;
  userEmail: string;
  supportEmail: string | null;
  appPrivacyPolicyLink: string | null;
  appLogo: string | null;
  appTosLink: string | null;
  appHomePage: string | null;
  redirectOrigin: string;
  scopes: string[];
  grantToken: string;
};

function OAuthForm({ redirectId }: { redirectId: string }) {
  const token = useAuthToken();

  const [data, setData] = useState<ClaimResult | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const hasFetched = useRef(false);

  useEffect(() => {
    if (hasFetched.current) {
      return;
    }
    hasFetched.current = true;
    jsonFetch(`${config.apiURI}/platform/oauth/claim`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ redirect: redirectId }),
    })
      .catch((e) => {
        console.error(e);
        setError(e);
      })
      .then((data) => setData(data));
  }, [redirectId]);

  if (error) {
    return <InvalidRedirect error={error} explanation="there was an error" />;
  }

  if (!data) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden md:flex-row">
        <div className="flex flex-1 flex-col overflow-hidden">
          <FullscreenLoading />
        </div>
      </div>
    );
  }

  return (
    // SidekickDB: the consent form is a Solid Glass card.
    <div className="text-foreground flex min-h-[100dvh] items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          {/* SidekickDB: plain-text name instead of upstream's logo. */}
          <span className="inline-flex items-center space-x-2">
            <span className="text-muted-foreground font-mono text-sm">
              SidekickDB
            </span>
          </span>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <span className="text-muted-foreground text-sm italic">
            Logged in as <span className="font-semibold">{data.userEmail}</span>
          </span>
          <div className="flex flex-row items-center gap-4">
            <div className="flex h-full">
              <AppLogo app={data} />
            </div>
            <Content>
              <p>
                <span className="font-bold">{data.appName}</span> wants access
                to your SidekickDB account.
              </p>
            </Content>
          </div>
          <Content>
            <p>
              Clicking "Grant access" will grant{' '}
              <span className="font-bold">{data.appName}</span> the following
              permissions:
            </p>
            <ul>
              {scopeDescriptions.map(({ description, applies }, i) => {
                if (applies(data.scopes)) {
                  return <li key={i}>{description}</li>;
                }
              })}
            </ul>
            <p className="text-sm">
              Clicking "Grant access" will take you back to{' '}
              <span className="font-bold">{data.redirectOrigin}</span>.
            </p>
          </Content>

          <form
            className="flex flex-col"
            action={`${config.apiURI}/platform/oauth/grant`}
            method="POST"
            onSubmit={() => setIsLoading(true)}
          >
            <input type="hidden" name="redirect_id" value={redirectId} />
            <input type="hidden" name="grant_token" value={data.grantToken} />
            <Button variant="secondary" type="submit" loading={isLoading}>
              Grant access
            </Button>
          </form>

          <form
            className="flex flex-col"
            action={`${config.apiURI}/platform/oauth/deny`}
            method="POST"
            onSubmit={() => setIsLoading(true)}
          >
            <input type="hidden" name="redirect_id" value={redirectId} />
            <input type="hidden" name="grant_token" value={data.grantToken} />
            <Button variant="secondary" type="submit" loading={isLoading}>
              Deny access
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function ClientPage() {
  const token = useAuthToken();
  // SidekickDB: the OAuth pages wear the Solid Glass style, like the dashboard.
  useSidekickGlass();
  // SidekickDB: and follows the dashboard's dark mode setting.
  useDarkModeClass(useDarkModeSetting());
  const router = useReadyRouter();

  const redirectId = router.query['redirect-id'] as string | null;

  if (!redirectId) {
    return (
      <InvalidRedirect explanation="the request is missing essential information" />
    );
  }

  if (!token) {
    return <Auth />;
  }

  return <OAuthForm redirectId={redirectId} />;
}

const Page = asClientOnlyPage(ClientPage);

export default Page;
