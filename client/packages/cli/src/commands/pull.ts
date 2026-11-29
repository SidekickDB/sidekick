import { Effect } from 'effect';
import type { OptsFromCommand, pullDef } from '../index.ts';
import { pullSchema } from '../lib/pullSchema.ts';
import { pullPerms } from '../lib/pullPerms.ts';
import { failOnOldConfigFiles } from '../util/oldConfigFiles.ts';

export type SchemaPermsOrBoth = 'schema' | 'perms' | 'all';

export const pullCommand = (
  arg: SchemaPermsOrBoth,
  opts: OptsFromCommand<typeof pullDef>,
) =>
  Effect.gen(function* () {
    arg ||= 'all';
    // SidekickDB: check every kind this command touches before any request
    // or write, so a half-renamed project changes nothing.
    yield* failOnOldConfigFiles(
      arg === 'all' ? ['schema', 'perms'] : [arg as 'schema' | 'perms'],
    );
    if (arg === 'schema' || arg === 'all') {
      yield* pullSchema({
        experimentalTypePreservation: opts.experimentalTypePreservation,
      });
    }
    if (arg === 'perms' || arg === 'all') {
      yield* pullPerms;
    }
  });
