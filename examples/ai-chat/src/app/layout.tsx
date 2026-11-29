import type { Metadata } from 'next';
import './globals.css';
import { InstantProvider } from '@/components/InstantProvider';
import { AuthGate } from '@/components/AuthGate';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getUnverifiedUserFromInstantCookie } from '@sidekickdb/react/nextjs';

export const metadata: Metadata = {
  title: 'AI Chat with SidekickDB Streams',
  description:
    'Resumable AI chat using SidekickDB Streams and the Vercel AI SDK',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUnverifiedUserFromInstantCookie(
    process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  );

  return (
    <html lang="en">
      <body>
        <InstantProvider user={user}>
          <TooltipProvider>
            <AuthGate>{children}</AuthGate>
          </TooltipProvider>
        </InstantProvider>
      </body>
    </html>
  );
}
