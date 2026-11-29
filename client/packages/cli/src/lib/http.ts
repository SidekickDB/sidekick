import { HttpClient, HttpClientRequest } from '@effect/platform';
import { version } from '@sidekickdb/version';
import { Context, Data, Effect, Layer, Schema } from 'effect';
import { AuthToken } from '../context/authToken.ts';
import { TimeoutException } from 'effect/Cause';
import { RequestError } from '@effect/platform/HttpClientError';
import { getBaseUrl } from './config.ts';

export { getBaseUrl, getDashUrl } from './config.ts';

export class SidekickHttp extends Context.Tag(
  'sidekick-cli/new/lib/http/SidekickHttp',
)<
  SidekickHttp,
  HttpClient.HttpClient.With<
    SidekickHttpError | TimeoutException | RequestError
  >
>() {}

export class SidekickHttpAuthed extends Context.Tag(
  'sidekick-cli/new/lib/http/SidekickHttpAuthed',
)<
  SidekickHttpAuthed,
  HttpClient.HttpClient.With<
    SidekickHttpError | TimeoutException | RequestError
  >
>() {}

export class SidekickHttpError extends Data.TaggedError('SidekickHttpError')<
  {
    methodAndUrl: string;
  } & typeof SidekickTypicalHttpErrorResponse.Type
> {}

// Pipe on an http client to set the command header
export const withCommand = (command: string) => {
  return (
    client: HttpClient.HttpClient.With<
      SidekickHttpError | TimeoutException | RequestError
    >,
  ) =>
    client.pipe(
      HttpClient.mapRequest((r) =>
        r.pipe(HttpClientRequest.setHeader(`X-Sidekick-Command`, command)),
      ),
    );
};

class SidekickTypicalHttpErrorResponse extends Schema.Struct({
  message: Schema.String,
  type: Schema.String.pipe(Schema.optional),
  hint: Schema.Record({ key: Schema.String, value: Schema.Any }).pipe(
    Schema.optional,
  ),
}) {}

export const SidekickHttpLive = Layer.effect(
  SidekickHttp,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const baseUrl = yield* getBaseUrl;
    return client.pipe(
      HttpClient.mapRequest((r) =>
        r.pipe(
          HttpClientRequest.prependUrl(baseUrl),
          HttpClientRequest.setHeader('X-Sidekick-Source', 'sidekick-cli'),
          HttpClientRequest.setHeader('X-Sidekick-Version', version),
        ),
      ),
      HttpClient.transformResponse((r) => r.pipe(Effect.timeout('5 minutes'))),
      HttpClient.filterStatusOk, // makes non 2xx http codes error
      // parses the non 2xx errors into known SidekickDB error shape
      HttpClient.transformResponse((r) =>
        r.pipe(
          Effect.catchTag('ResponseError', (requestError) =>
            Effect.gen(function* () {
              const jsonBody = yield* requestError.response.json.pipe(
                Effect.andThen(
                  Schema.decodeUnknown(SidekickTypicalHttpErrorResponse),
                ),
                Effect.mapError(
                  (e) =>
                    new SidekickHttpError({
                      message:
                        'Error making request to ' + requestError.methodAndUrl,
                      type: e._tag,
                      methodAndUrl: requestError.methodAndUrl,
                    }),
                ),
              );

              // The hint.message is usually better error message
              let message = jsonBody.message;
              if (
                jsonBody.hint?.message &&
                typeof jsonBody.hint.message === 'string'
              ) {
                message = jsonBody.hint.message;
              }

              return yield* new SidekickHttpError({
                message: message,
                methodAndUrl: requestError.methodAndUrl,
                hint: jsonBody.hint,
                type: jsonBody.type || 'Unknown type',
              });
            }),
          ),
        ),
      ),
    );
  }),
);

export const SidekickHttpAuthedLive = Layer.effect(
  SidekickHttpAuthed,
  Effect.gen(function* () {
    const http = yield* SidekickHttp;
    const authToken = yield* AuthToken;
    return http.pipe(
      HttpClient.mapRequestEffect((r) =>
        authToken.getAuthToken.pipe(
          Effect.map((token) =>
            r.pipe(
              HttpClientRequest.setHeader('Authorization', `Bearer ${token}`),
            ),
          ),
        ),
      ),
    );
  }),
);
