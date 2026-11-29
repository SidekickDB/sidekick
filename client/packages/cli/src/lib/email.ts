import { HttpBody } from '@effect/platform';
import { Effect, Schema } from 'effect';
import { CurrentApp } from '../context/currentApp.ts';
import { BadArgsError } from '../errors.ts';
import { readLocalEmailFile } from '../old.js';
import { SidekickHttpAuthed } from './http.ts';
import { failOnOldConfigFiles } from '../util/oldConfigFiles.ts';

export const EmailConfig = Schema.Struct({
  authEmail: Schema.Struct({
    subject: Schema.String,
    senderName: Schema.String,
    senderEmail: Schema.NullishOr(Schema.String),
    body: Schema.String,
  }),
});

export class NoEmailFileFound extends Schema.TaggedError<NoEmailFileFound>(
  'NoEmailFileFound',
)('NoEmailFileFound', {
  message: Schema.String,
}) {}

export const readEmailConfig = (emailPath?: string) =>
  Effect.gen(function* () {
    // SidekickDB: stop when only an old-named email file exists.
    yield* failOnOldConfigFiles(['email'], emailPath);
    const emailFile = yield* Effect.tryPromise({
      try: () => readLocalEmailFile(emailPath),
      catch: (e) =>
        BadArgsError.make({
          message: `Error reading sidekick.email.ts file: ${e}`,
        }),
    });

    if (!emailFile) {
      return yield* NoEmailFileFound.make({
        message:
          "We couldn't find your `sidekick.email.ts` file. Make sure it's in the root directory. (Hint: You can use an SIDEKICK_EMAIL_FILE_PATH environment variable to specify it.)",
      });
    }

    return yield* Schema.decodeUnknown(EmailConfig)(emailFile.email).pipe(
      Effect.catchTag('ParseError', (e) =>
        BadArgsError.make({
          message: `Invalid sidekick.email.ts file: ${e.message}`,
        }),
      ),
    );
  });

export const sendSenderVerification = Effect.gen(function* () {
  const http = yield* SidekickHttpAuthed;
  const { appId } = yield* CurrentApp;
  yield* http.post(`/dash/apps/${appId}/sender-verification/send-magic-code`);
});

export const submitVerification = Effect.fn(function* (code: string) {
  const http = yield* SidekickHttpAuthed;
  const { appId } = yield* CurrentApp;
  yield* http.post(
    `/dash/apps/${appId}/sender-verification/verify-magic-code`,
    {
      body: HttpBody.unsafeJson({ code }),
    },
  );
});

export const VerificationSchema = Schema.Struct({
  server: Schema.Struct({
    'verified?': Schema.Boolean.pipe(Schema.NullishOr),
  }),
  verification: Schema.Struct({
    Confirmed: Schema.Boolean,
    ID: Schema.Number,
    EmailAddress: Schema.String,
    DKIMHost: Schema.String,
    ReturnPathDomain: Schema.String,
    DKIMPendingTextValue: Schema.String,
    ReturnPathDomainCNAMEValue: Schema.String,
    DKIMTextValue: Schema.String,
    DKIMPendingHost: Schema.String,
  }).pipe(Schema.NullishOr),
});

// SidekickDB: a response this CLI cannot read (for example one without the
// `server` key, from a server of another release) says so instead of
// printing a schema error.
export const decodeVerification = (body: unknown) =>
  Schema.decodeUnknown(VerificationSchema)(body).pipe(
    Effect.mapError(
      () =>
        new BadArgsError({
          message:
            'The server answered the sender verification request in a form this CLI does not read. Use a CLI from the same release as the server.',
        }),
    ),
  );

export const getVerification = Effect.gen(function* () {
  const http = yield* SidekickHttpAuthed;
  const { appId } = yield* CurrentApp;

  const body = yield* http
    .get(`/dash/apps/${appId}/sender-verification`)
    .pipe(Effect.flatMap((res) => res.json));
  return yield* decodeVerification(body);
});
