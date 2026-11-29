import { Effect } from 'effect';
import { SidekickHttpAuthed } from '../lib/http.ts';
import { CurrentApp } from '../context/currentApp.ts';
import { HttpClientResponse } from '@effect/platform';
import { DashAppResponse } from '../commands/info.ts';

export const getAppName = Effect.gen(function* () {
  const authedHttp = yield* SidekickHttpAuthed;
  const { appId } = yield* CurrentApp;
  const appInfo = yield* authedHttp
    .get(`/dash/apps/${appId}`)
    .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(DashAppResponse)));
  return appInfo.app.title;
});
