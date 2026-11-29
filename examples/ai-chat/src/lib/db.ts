import { init } from '@sidekickdb/react/nextjs';
import schema from '@/sidekick.schema';

export const db = init({
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  schema,
  firstPartyPath: '/api/sidekick',
});
