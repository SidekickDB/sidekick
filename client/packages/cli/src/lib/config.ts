import { Config, Effect, Option, Schema } from 'effect';
import { oauthCallbackURL } from '@sidekickdb/platform';
import { BadArgsError } from '../errors.ts';
import { readSidekickConfigFile } from '../util/sidekickConfig.ts';

const HttpUrl = Schema.URL.pipe(
  Schema.filter(
    (url) =>
      url.protocol === 'http:' ||
      url.protocol === 'https:' ||
      'Expected an HTTP(S) URL',
  ),
);

export const missingApiUrlMessage =
  'No SidekickDB server URL configured. Set the SIDEKICK_CLI_API_URI ' +
  'environment variable (for example SIDEKICK_CLI_API_URI=https://sidekick.example.com) ' +
  'or add `apiURI` to sidekick.config.ts. SidekickDB has no default server.';

export const missingDashUrlMessage =
  'No SidekickDB dashboard URL configured. Set the SIDEKICK_CLI_DASH_URI ' +
  'environment variable (for example SIDEKICK_CLI_DASH_URI=https://dash.sidekick.example.com) ' +
  'or add `dashURI` to sidekick.config.ts. SidekickDB has no default dashboard.';

export const getBaseUrl = Effect.gen(function* () {
  const setEnv = yield* Config.string('SIDEKICK_CLI_API_URI').pipe(
    Config.option,
  );
  const dev = yield* Config.boolean('SIDEKICK_CLI_DEV').pipe(
    Config.withDefault(false),
  );

  // SidekickDB: a blank value counts as unset.
  if (Option.isSome(setEnv) && setEnv.value.trim() !== '') {
    return setEnv.value;
  }

  const sidekickConfig = yield* Effect.tryPromise(readSidekickConfigFile);
  if (sidekickConfig?.apiURI !== undefined) {
    yield* Schema.decodeUnknown(HttpUrl)(sidekickConfig.apiURI).pipe(
      Effect.mapError(() =>
        BadArgsError.make({
          message:
            'Invalid apiURI in sidekick.config.ts. Expected a valid HTTP(S) URL.',
        }),
      ),
    );
    return sidekickConfig.apiURI;
  }

  if (dev) {
    return 'http://localhost:8888';
  }

  return yield* BadArgsError.make({ message: missingApiUrlMessage });
});

export const getOAuthCallbackUrl = getBaseUrl.pipe(
  Effect.map(oauthCallbackURL),
);

/**
 * Dashboard URL from SIDEKICK_CLI_DASH_URI, sidekick.config.ts or
 * SIDEKICK_CLI_DEV, or `Option.none()` when none of them is set.
 */
export const getOptionalDashUrl = Effect.gen(function* () {
  const setEnv = yield* Config.string('SIDEKICK_CLI_DASH_URI').pipe(
    Config.option,
  );
  const dev = yield* Config.boolean('SIDEKICK_CLI_DEV').pipe(
    Config.withDefault(false),
  );

  // SidekickDB: a blank value counts as unset.
  if (Option.isSome(setEnv) && setEnv.value.trim() !== '') {
    return Option.some(setEnv.value);
  }

  const sidekickConfig = yield* Effect.tryPromise(readSidekickConfigFile);
  if (sidekickConfig?.dashURI !== undefined) {
    yield* Schema.decodeUnknown(HttpUrl)(sidekickConfig.dashURI).pipe(
      Effect.mapError(() =>
        BadArgsError.make({
          message:
            'Invalid dashURI in sidekick.config.ts. Expected a valid HTTP(S) URL.',
        }),
      ),
    );
    return Option.some(sidekickConfig.dashURI);
  }

  if (dev) {
    return Option.some('http://localhost:3000');
  }

  return Option.none<string>();
});

export const getDashUrl = getOptionalDashUrl.pipe(
  Effect.flatMap((dashUrl) =>
    Option.isSome(dashUrl)
      ? Effect.succeed(dashUrl.value)
      : BadArgsError.make({ message: missingDashUrlMessage }),
  ),
);
