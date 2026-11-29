import { Effect, Layer, Ref } from 'effect';
import * as NodeHttpClient from '@effect/platform-node/NodeHttpClient';
import { PlatformApi } from '../src/context/platformApi.ts';
import { CurrentApp } from '../src/context/currentApp.ts';
import { SidekickHttpAuthedLive, SidekickHttpLive } from '../src/lib/http.ts';
import { AuthToken } from '../src/context/authToken.ts';
import { GlobalOpts } from '../src/context/globalOpts.ts';

export const getAppLayer = (title: string) =>
  Effect.gen(function* () {
    const platform = yield* PlatformApi;
    const app = yield* platform.use((api) =>
      api.createTemporaryApp({
        title: title,
      }),
    );

    const authTokenRef = yield* Ref.make(app.app.adminToken);

    const test = Layer.mergeAll(
      Layer.provideMerge(
        SidekickHttpAuthedLive,
        Layer.merge(
          SidekickHttpLive.pipe(Layer.provide(NodeHttpClient.layer)),
          Layer.succeed(AuthToken, {
            getAuthToken: Ref.get(authTokenRef),
            getSource: Effect.succeed('env' as const),
            setAuthToken: (authToken: string) =>
              Ref.set(authTokenRef, authToken),
          }),
        ),
      ),

      Layer.succeed(GlobalOpts, { yes: true }),
    ).pipe(
      Layer.provideMerge(
        Layer.succeed(CurrentApp, {
          appId: app.app.id,
          source: 'env',
          adminToken: app.app.adminToken,
        }),
      ),
    );
    return test;
  }).pipe(Effect.provide(PlatformApi.Default));
