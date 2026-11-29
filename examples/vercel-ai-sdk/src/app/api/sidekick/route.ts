import { createSidekickRouteHandler } from '@sidekickdb/react';

const appId = process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!;

const handler = createSidekickRouteHandler({ appId });

export async function POST(request: Request) {
  return handler.POST(request);
}
