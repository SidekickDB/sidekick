import { Effect } from 'effect';
import { PlatformApi as SidekickPlatformApi } from '@sidekickdb/platform';
import { AuthToken } from '../context/authToken.ts';
import { getBaseUrl } from './config.ts';

export const getAuthedPlatformApi = Effect.gen(function* () {
  const apiURI = yield* getBaseUrl;
  const authToken = yield* AuthToken;
  const token = yield* authToken.getAuthToken;
  return new SidekickPlatformApi({ apiURI, auth: { token } });
});
