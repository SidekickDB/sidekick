import { Effect, Option } from 'effect';
import { initDef } from '../index.ts';
import type { OptsFromCommand } from '../index.ts';
import { readLocalPermsFile, readLocalSchemaFile } from '../old.js';
import { pullSchema } from '../lib/pullSchema.ts';
import { pullPerms } from '../lib/pullPerms.ts';
import { promptOk } from '../lib/ui.ts';
import { pushSchema } from '../lib/pushSchema.ts';
import { pushPerms } from '../lib/pushPerms.ts';
import { failOnOldConfigFiles } from '../util/oldConfigFiles.ts';

export const initCommand = (_options: OptsFromCommand<typeof initDef>) =>
  Effect.gen(function* () {
    // SidekickDB: stop when only old-named schema or perms files exist.
    yield* failOnOldConfigFiles(['schema', 'perms']);
    yield* Effect.matchEffect(
      Effect.tryPromise(readLocalSchemaFile).pipe(
        // Throws NoSuchElementException if no file found
        Effect.flatMap(Option.fromNullable),
      ),
      {
        onFailure: () => pullSchema({ experimentalTypePreservation: false }),
        onSuccess: () =>
          Effect.gen(function* () {
            const doSchemaPush = yield* promptOk(
              {
                promptText: '\nFound local schema. Push it to the new app?',
                defaultValue: false,
                inline: true,
              },
              true,
            );
            if (doSchemaPush) {
              yield* pushSchema();
            }
          }),
      },
    );

    yield* Effect.matchEffect(
      Effect.tryPromise(readLocalPermsFile).pipe(
        // Throws NoSuchElementException if no file found
        Effect.flatMap(Option.fromNullable),
      ),
      {
        onFailure: () => pullPerms,
        onSuccess: () =>
          Effect.gen(function* () {
            const doPermsPush = yield* promptOk(
              {
                promptText: '\nFound local perms. Push it to the new app?',
                defaultValue: false,
                inline: true,
              },
              true,
            );
            if (doPermsPush) {
              yield* pushPerms;
            }
          }),
      },
    );
  });
