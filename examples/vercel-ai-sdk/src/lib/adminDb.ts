import { init as initAdmin } from '@sidekickdb/admin';
import schema from '@/sidekick.schema';

export const adminDb = initAdmin({
  appId: process.env.NEXT_PUBLIC_INSTANT_APP_ID!,
  adminToken: process.env.INSTANT_APP_ADMIN_TOKEN!,
  schema,
});
