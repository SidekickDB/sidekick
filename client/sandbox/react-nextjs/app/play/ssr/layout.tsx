import { SidekickProvider } from './SidekickProvider';
import { getUnverifiedUserFromSidekickCookie } from '@sidekickdb/react/nextjs';

// (server page)
export default async function ({ children }: { children: React.ReactNode }) {
  const user = await getUnverifiedUserFromSidekickCookie(
    process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  );

  if (!process.env.NEXT_PUBLIC_SIDEKICK_APP_ID) {
    return <div>No app id found</div>;
  }

  return (
    <div>
      <SidekickProvider user={user}>{children}</SidekickProvider>
    </div>
  );
}
