import { NextPageWithLayout } from '../_app';
import { asClientOnlyPage, ClientOnly } from '@/components/clientOnlyPage';
import {
  MainDashLayout,
  useFetchedDash,
} from '@/components/dash/MainDashLayout';
import {
  ActionForm,
  Button,
  Card,
  CardContent,
  ScreenHeading,
  TextInput,
} from '@/components/dash/ui';
import config from '@/lib/config';
import { TokenContext } from '@/lib/contexts';
import { jsonFetch } from '@/lib/fetch';
import { SidekickApp } from '@/lib/types';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { ReactElement, useContext, useState } from 'react';
import { v4 } from 'uuid';
import { usePostHog } from 'posthog-js/react';

const Page: NextPageWithLayout = asClientOnlyPage(NewApp);

function NewApp() {
  const [name, setName] = useState('');
  const dashResponse = useFetchedDash();
  const token = useContext(TokenContext);
  const router = useRouter();
  const posthog = usePostHog();

  function onCreateApp(r: { name: string }) {
    const orgId =
      dashResponse.data.currentWorkspaceId === 'personal'
        ? undefined
        : dashResponse.data.currentWorkspaceId;
    const existingApps = dashResponse.data.apps;
    const app: SidekickApp & {
      org_id?: string | null | undefined;
    } = {
      id: v4(),
      pro: false,
      title: r.name.trim(),
      org_id: orgId,
      admin_token: v4(),
      created_at: new Date().toISOString(),
      rules: null,
      rules_version: null,
      members: [],
      invites: [],
      user_app_role: 'owner',
      magic_code_email_template: null,
      magic_code_expiry_minutes: null,
      org: null,
      webhooks: [],
    };

    const promise = createApp(token, app);
    promise.then(() => {
      posthog.capture('app_create', {
        app_id: app.id,
        is_first_app: existingApps.length === 0,
      });
    });
    dashResponse.addNewAppOptimistically(promise, app);
    router.replace(
      `/dash?app=${app.id}&t=home&s=main&org=${dashResponse.data.currentWorkspaceId}`,
    );
  }
  return (
    <>
      {/* SidekickDB: the form is a stock card (Solid Glass), its texts in
          token colours. */}
      <div className="my-auto grid h-full w-full place-items-center p-4">
        <Card className="w-full max-w-md">
          <CardContent>
            <ActionForm className="flex flex-col gap-4">
              <div className="mb-2 flex justify-center text-4xl">🔥</div>
              <ScreenHeading className="text-center">
                Time for a new app?
              </ScreenHeading>
              {dashResponse.data.workspace.type === 'org' && (
                <p className="text-muted-foreground w-full text-base">
                  This app will be created in the{' '}
                  <strong className="text-foreground">
                    {dashResponse.data.workspace.org.title}
                  </strong>{' '}
                  organization.
                </p>
              )}
              <p className="text-muted-foreground text-base">
                What would you like to call it?
              </p>
              <TextInput
                autoFocus
                placeholder="Name your app"
                value={name}
                onChange={(n) => setName(n)}
              />
              <Button
                type="submit"
                disabled={name.trim().length === 0}
                onClick={() => onCreateApp({ name })}
              >
                Let's go!
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => router.back()}
              >
                Nevermind
              </Button>
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

Page.getLayout = function getLayout(page: ReactElement) {
  return (
    <ClientOnly>
      <Head>
        <title>Create App</title>
      </Head>
      <MainDashLayout>{page}</MainDashLayout>
    </ClientOnly>
  );
};

export default Page;

export function createApp(
  token: string,
  toCreate: {
    id: string;
    title: string;
    admin_token: string;
    org_id?: string | null | undefined;
  },
) {
  return jsonFetch(`${config.apiURI}/dash/apps`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(toCreate),
  });
}
