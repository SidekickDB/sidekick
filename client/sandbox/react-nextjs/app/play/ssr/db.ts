'use client';
import { init } from '@sidekickdb/react/nextjs';
import schema from './sidekick.schema';

export const appId = process.env.NEXT_PUBLIC_SIDEKICK_APP_ID;

export const db = init({
  appId: appId!,
  firstPartyPath: '/api/sidekick',
  apiURI: 'http://localhost:8888',
  websocketURI: 'ws://localhost:8888/runtime/session',
  schema,
  useDateObjects: true,
});
