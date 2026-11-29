import { init } from '@sidekickdb/react/nextjs';
import schema from '@/sidekick.schema';

export const db = init({
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  // SidekickDB: your server's URL; there is no default server.
  apiURI: process.env.NEXT_PUBLIC_SIDEKICK_API_URI,
  schema,
  firstPartyPath: '/api/sidekick',
});
