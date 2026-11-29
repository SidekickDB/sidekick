// SidekickDB: the CLI reads its config files only under their sidekick.*
// names. A project that still has a file under the name from before the
// rename stops with a message that names both files, instead of the file
// being ignored (push would report it missing, pull would write a second
// file next to it). Only the old file's existence is checked; it is never
// read. The old prefix is spelled in two parts so that the rename rules
// leave it alone. Everything for this check is in this file.
import { statSync } from 'node:fs';
import { basename, dirname, join, parse, relative } from 'node:path';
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

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

// The directories the loader (unconfig's findUp) searches: the working
// directory and each parent, up to but not including the filesystem root.
function searchedDirs(cwd: string) {
  const root = parse(cwd).root;
  const dirs: string[] = [];
  let current = cwd;
  while (current && current !== root) {
    dirs.push(current);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return dirs;
}

/**
 * The old-named file to rename and its new name. The search covers the same
 * directories and candidate places as the loader, but level by level: at
 * each directory, from the working directory up, a sidekick.* file of this
 * kind ends it, otherwise an old-named one at one of those places is
 * reported. The loader goes candidate by candidate instead (each candidate
 * through every level, the first with a match wins), so it may load a
 * sidekick.* file further up than an old-named one this reports. That errs
 * on the safe side: it stops whenever an old-named file is nearer than every
 * sidekick.* file. An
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
  for (const dir of searchedDirs(cwd)) {
    if (paths.some((p) => isFile(join(dir, p)))) return null;
    for (const p of paths) {
      const old = join(
        dirname(p),
        basename(p).replace(/^sidekick\./, OLD_PREFIX),
      );
      if (isFile(join(dir, old)))
        return {
          found: relative(cwd, join(dir, old)),
          rename: relative(cwd, join(dir, p)),
        };
    }
  }
  return null;
}

export function oldConfigFileError(
  found: string,
  rename: string,
  kind: ConfigFileKind,
) {
  // Nothing imports the config file; the others are imported by the app.
  const imports = kind === 'config' ? '' : ' (and update the imports of it)';
  return new OldConfigFileError({
    message: `Found ${found}, which SidekickDB no longer reads. Rename it to ${rename}${imports}.`,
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
      if (old) return yield* oldConfigFileError(old.found, old.rename, kind);
    }
  });
