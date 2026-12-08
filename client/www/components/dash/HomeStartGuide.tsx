import { useState } from 'react';
import { CheckIcon, ExternalLinkIcon } from 'lucide-react';
import { SidekickApp } from '@/lib/types';
import { usePostHog } from 'posthog-js/react';
import confetti from 'canvas-confetti';
import {
  SectionHeading,
  SubsectionHeading,
  Copyable,
  Select,
  Button,
} from '@/components/dash/ui';

/**
 * Converts an app title to a valid directory name.
 */
function toDirectoryName(title: string): string {
  const dirName = title
    .toLowerCase() // Convert to lowercase
    .replace(/[\s_]+/g, '-') // Replace spaces and underscores with hyphens
    .replace(/[^a-z0-9-]/g, '') // Remove any characters that aren't alphanumeric or hyphens
    .replace(/-+/g, '-') // Collapse multiple hyphens into one
    .replace(/^-|-$/g, ''); // Remove leading/trailing hyphens

  return dirName || 'sidekick-app'; // Fall back to 'sidekick-app' if result is empty
}

function randomInRange(min: number, max: number) {
  return Math.random() * (max - min) + min;
}

function shellQuote(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

type Framework = 'nextjs' | 'expo';
type CliBackend = { apiURI: string; dashURI: string };

type Step = {
  id: string;
  title: string;
  description: string;
  command?: string;
  link?: string;
};

const frameworkConfig: Record<
  Framework,
  {
    flag: string;
    devCommand: string;
    viewStep: { type: 'link'; url: string } | { type: 'text'; text: string };
  }
> = {
  nextjs: {
    flag: '--next',
    devCommand: 'npm run dev',
    viewStep: { type: 'link', url: 'http://localhost:3000' },
  },
  expo: {
    flag: '--expo',
    devCommand: 'npx expo start',
    viewStep: {
      type: 'text',
      text: 'Scan the QR code in your terminal to open the app in Expo Go',
    },
  },
};

function getSteps(
  framework: Framework,
  dirName: string,
  appId: string,
  adminToken: string,
  backend?: CliBackend,
): Step[] {
  const config = frameworkConfig[framework];
  const backendEnv = backend
    ? `SIDEKICK_CLI_API_URI=${shellQuote(backend.apiURI)} SIDEKICK_CLI_DASH_URI=${shellQuote(backend.dashURI)} `
    : '';
  const viewStep: Step =
    config.viewStep.type === 'link'
      ? {
          id: 'start_guide_view_app',
          title: 'View your app',
          description: 'Open your browser to see the app running locally',
          link: config.viewStep.url,
        }
      : {
          id: 'start_guide_view_app',
          title: 'View your app',
          description: config.viewStep.text,
        };

  return [
    {
      id: 'start_guide_create_project',
      title: 'Create your project',
      description: `Scaffold a new ${framework === 'nextjs' ? 'Next.js' : 'Expo'} app with SidekickDB pre-configured`,
      command: `${backendEnv}npx create-sidekick-app ${dirName} --app ${appId} --token ${adminToken} ${config.flag} --rules`,
    },
    {
      id: 'start_guide_start_server',
      title: 'Start the dev server',
      description: 'Navigate to your project and run the development server',
      command: `cd ${dirName} && ${config.devCommand}`,
    },
    viewStep,
  ];
}

export function AppStart({
  app,
  backend,
}: {
  app: SidekickApp;
  backend?: CliBackend;
}) {
  const { id: appId, title: appTitle, admin_token: adminToken } = app;
  const posthog = usePostHog();
  const [framework, setFramework] = useState<Framework>('nextjs');
  const dirName = toDirectoryName(appTitle);
  const steps = getSteps(framework, dirName, appId, adminToken, backend);

  const trackCopy = (stepId: string) => {
    posthog.capture(stepId, {
      framework: framework === 'nextjs' ? 'web' : 'mobile',
      app_id: appId,
    });
  };

  return (
    <div>
      <SectionHeading>Getting Started</SectionHeading>
      <div className="flex flex-wrap items-center gap-1 pt-1">
        <span>Run these commands to create a new</span>
        <Select
          value={framework}
          options={[
            { label: 'web app', value: 'nextjs' },
            { label: 'mobile app', value: 'expo' },
          ]}
          onChange={(option) => option && setFramework(option.value)}
        />
        <span>with your credentials.</span>
      </div>

      <div className="mt-6">
        {steps.map((step, index) => (
          <div key={index} className="flex gap-4">
            <div className="flex flex-col items-center">
              {/* SidekickDB: token colours (Solid Glass). */}
              <div className="border-border bg-muted text-foreground flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border text-sm font-medium">
                {index + 1}
              </div>
              {index < steps.length - 1 && (
                <div className="bg-border h-full w-px" />
              )}
            </div>
            <div className="min-w-0 flex-1 pb-2">
              <SubsectionHeading>{step.title}</SubsectionHeading>
              <p className="text-muted-foreground mt-1 text-sm">
                {step.description}
              </p>
              {step.command && (
                <div className="mt-3 mb-4">
                  <Copyable
                    value={step.command}
                    label="$"
                    onCopy={() => trackCopy(step.id)}
                  />
                </div>
              )}
              {step.link && (
                <div className="mt-3 mb-4">
                  <a
                    href={step.link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm text-blue-700 hover:underline dark:text-blue-300"
                  >
                    {step.link}
                    <ExternalLinkIcon className="size-4" aria-hidden="true" />
                  </a>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Success message */}
      <div className="border-border mt-2 border-t pt-6">
        <div className="flex gap-4">
          <div className="flex flex-col items-center">
            <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-green-600/30 bg-green-100 dark:bg-green-900/30">
              <CheckIcon
                className="size-4 text-green-700 dark:text-green-400"
                aria-hidden="true"
              />
            </div>
          </div>
          <div className="flex-1">
            <SubsectionHeading>Got it working?</SubsectionHeading>
            <p className="text-muted-foreground mt-1 text-sm">
              Give yourself a pat on the back!
            </p>
            <Button
              variant="secondary"
              className="mt-3"
              size="normal"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const originX = (rect.x + 0.5 * rect.width) / window.innerWidth;
                const originY =
                  (rect.y + 0.5 * rect.height) / window.innerHeight;

                confetti({
                  angle: randomInRange(55, 125),
                  spread: randomInRange(50, 70),
                  particleCount: randomInRange(50, 100),
                  origin: { x: originX, y: originY },
                });

                posthog.capture('start_guide_celebration', { app_id: appId });
              }}
            >
              Heck yeah!
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
