import type { Metadata } from 'next';
import './globals.css';
import { SidekickProvider } from '@/components/SidekickProvider';
import { AuthGate } from '@/components/AuthGate';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getUnverifiedUserFromSidekickCookie } from '@sidekickdb/react/nextjs';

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
  const user = await getUnverifiedUserFromSidekickCookie(
    process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  );

  return (
    <html lang="en">
      <body>
        <SidekickProvider user={user}>
          <TooltipProvider>
            <AuthGate>{children}</AuthGate>
          </TooltipProvider>
        </SidekickProvider>
      </body>
    </html>
  );
}
