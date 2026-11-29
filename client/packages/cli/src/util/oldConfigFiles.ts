// SidekickDB: the CLI reads its config files only under their sidekick.*
// names. A project that still has a file under the name from before the
// rename stops with a message that names both files, instead of the file
// being ignored (push would report it missing, pull would write a second
// file next to it). Only the old file's existence is checked; it is never
// read. The old prefix is spelled in two parts so that the rename rules
// leave it alone. Everything for this check is in this file.
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Data, Effect } from 'effect';
import {
  getEmailReadCandidates,
  getPermsReadCandidates,
  getSchemaReadCandidates,
} from './findConfigCandidates.ts';

const OLD_PREFIX = 'ins' + 'tant.';

export class OldConfigFileError extends Data.TaggedError('OldConfigFileError')<{
  message: string;
}> {}

export type ConfigFileKind = 'schema' | 'perms' | 'email' | 'config';

const CONFIG_CANDIDATE = {
  files: 'sidekick.config',
  extensions: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs', 'json'],
};

function candidates(kind: ConfigFileKind, emailPath?: string) {
  switch (kind) {
    case 'schema':
      return getSchemaReadCandidates();
    case 'perms':
      return getPermsReadCandidates();
    case 'email':
      return getEmailReadCandidates(emailPath);
    case 'config':
      return [CONFIG_CANDIDATE];
  }
}

/**
 * The old-named file to rename and its new name, when no sidekick.* file of
 * this kind exists but an old-named one does at one of the same places. An
 * explicit path (an environment variable, --file) is used as given, so it is
 * not checked.
 */
export function findOldConfigFile(
  kind: ConfigFileKind,
  emailPath?: string,
): { found: string; rename: string } | null {
  if (
    kind !== 'config' &&
    (emailPath || process.env[`SIDEKICK_${kind.toUpperCase()}_FILE_PATH`])
  )
    return null;
  const list = candidates(kind, emailPath);
  if (list.some((c) => !c.extensions)) return null;
  const cwd = process.cwd();
  const paths = list.flatMap((c) =>
    c.extensions!.map((ext) => `${c.files}.${ext}`),
  );
  if (paths.some((p) => existsSync(join(cwd, p)))) return null;
  for (const p of paths) {
    const old = join(
      dirname(p),
      basename(p).replace(/^sidekick\./, OLD_PREFIX),
    );
    if (existsSync(join(cwd, old))) return { found: old, rename: p };
  }
  return null;
}

export function oldConfigFileError(found: string, rename: string) {
  return new OldConfigFileError({
    message: `Found ${found}, which SidekickDB no longer reads. Rename it to ${rename} (and update the imports of it).`,
  });
}

/** Fails with OldConfigFileError for the first kind that has an old file. */
export const failOnOldConfigFiles = (
  kinds: ConfigFileKind[],
  emailPath?: string,
) =>
  Effect.gen(function* () {
    for (const kind of kinds) {
      const old = findOldConfigFile(kind, emailPath);
      if (old) return yield* oldConfigFileError(old.found, old.rename);
    }
  });
