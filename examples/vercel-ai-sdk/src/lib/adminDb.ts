import { init as initAdmin } from '@sidekickdb/admin';
import schema from '@/sidekick.schema';

export const adminDb = initAdmin({
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  // SidekickDB: your server's URL; there is no default server.
  apiURI: process.env.NEXT_PUBLIC_SIDEKICK_API_URI,
  adminToken: process.env.SIDEKICK_APP_ADMIN_TOKEN!,
  schema,
});
