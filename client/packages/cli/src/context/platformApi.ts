import { PlatformApi as SidekickPlatformApi } from '@sidekickdb/platform';
import { Data, Effect } from 'effect';
import { getBaseUrl } from '../lib/http.ts';

export class PlatformApiError extends Data.TaggedError('PlatformApiError')<{
  message: string;
  cause: unknown;
}> {}

export class PlatformApi extends Effect.Service<PlatformApi>()(
  'sidekick-cli/new/context/platformApi',
  {
    effect: Effect.gen(function* () {
      const origin = yield* getBaseUrl;
      const apiClient = new SidekickPlatformApi({
        apiURI: origin,
      });

      return {
        use: <R>(
          fun: (api: typeof apiClient) => Promise<R>,
          errorMessage?: string,
        ) =>
          Effect.tryPromise({
            try: (_signal) => fun(apiClient),
            catch: (e) =>
              new PlatformApiError({
                message: errorMessage || 'Error using platform api',
                cause: e,
              }),
          }),
      };
    }),
  },
) {}
