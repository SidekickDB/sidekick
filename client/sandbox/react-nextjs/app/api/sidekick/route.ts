import { createSidekickRouteHandler } from '@sidekickdb/react/nextjs';

export const { POST } = createSidekickRouteHandler({
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
});
