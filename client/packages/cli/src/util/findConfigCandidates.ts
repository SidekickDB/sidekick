import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import chalk from 'chalk';
import { envNameForDisplay } from './envAliases.ts';

type ConfigCandidate = {
  files: string;
  extensions?: string[];
  transform: (code: string) => string;
};

/**
 * Some framework packages can't be loaded in a Node.js CLI context:
 * - @sidekickdb/react-native brings in react-native which isn't available
 * - @sidekickdb/svelte re-exports .svelte files which can't be parsed
 * - @sidekickdb/vue re-exports .vue files which can't be parsed
 *
 * Since schema files only need schema types (i, id, tx, etc.) which all
 * come from @sidekickdb/core, we rewrite these imports to a safe export
 * in the package that only re-exports from @sidekickdb/core.
 */
function transformImports(code: string): string {
  return code
    .replace(
      /["']@sidekickdb\/react-native["']/g,
      '"@sidekickdb/react-native/dist/cli"',
    )
    .replace(/["']@sidekickdb\/svelte["']/g, '"@sidekickdb/svelte/dist/cli"')
    .replace(/["']@sidekickdb\/vue["']/g, '"@sidekickdb/vue/dist/cli"');
}

function findPathsRecursive(
  baseDir: string,
  maxDepth: number,
  fileName: string,
): string[] {
  const paths: string[] = [];
  const cwd = process.cwd();

  const scanDir = (currentDir: string, currentDepth: number): void => {
    if (currentDepth > maxDepth) return;

    const fullPath = join(cwd, currentDir);
    if (!existsSync(fullPath)) return;

    paths.push(join(currentDir, fileName));

    if (currentDepth < maxDepth) {
      try {
        const entries = readdirSync(fullPath, { withFileTypes: true });
        for (const entry of entries) {
          if (
            entry.isDirectory() &&
            !entry.name.startsWith('.') &&
            entry.name !== 'node_modules'
          ) {
            scanDir(join(currentDir, entry.name), currentDepth + 1);
          }
        }
      } catch (err) {
        console.error(`Error scanning directory ${fullPath}: ${err}`);
      }
    }
  };

  scanDir(baseDir, 0);
  return paths;
}

function getEnvSchemaPathWithLogging(): string | undefined {
  const path = process.env.INSTANT_SCHEMA_FILE_PATH;
  if (path) {
    console.log(
      `Using ${envNameForDisplay('INSTANT_SCHEMA_FILE_PATH')}=${chalk.green(process.env.INSTANT_SCHEMA_FILE_PATH)}`,
    );
  }
  return path;
}

function getEnvPermsPathWithLogging(): string | undefined {
  const path = process.env.INSTANT_PERMS_FILE_PATH;
  if (path) {
    console.log(
      `Using ${envNameForDisplay('INSTANT_PERMS_FILE_PATH')}=${chalk.green(process.env.INSTANT_PERMS_FILE_PATH)}`,
    );
  }
  return path;
}

function getEnvEmailPathWithLogging(): string | undefined {
  const path = process.env.INSTANT_EMAIL_FILE_PATH;
  if (path) {
    console.log(
      `Using ${envNameForDisplay('INSTANT_EMAIL_FILE_PATH')}=${chalk.green(process.env.INSTANT_EMAIL_FILE_PATH)}`,
    );
  }
  return path;
}

export function getSchemaReadCandidates(): ConfigCandidate[] {
  const existing = getEnvSchemaPathWithLogging();

  if (existing) {
    return [{ files: existing, transform: transformImports }];
  }
  const extensions = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'];
  const candidates: ConfigCandidate[] = [];

  candidates.push({
    files: 'sidekick.schema',
    extensions,
    transform: transformImports,
  });

  // matches: src/any-folder/any-folder/sidekick.schema
  //          src/any-folder/sidekick.schema
  //          src/sidekick.schema
  // 3 levels in case someone does src/lib/db/sidekick.schema
  const srcPaths = findPathsRecursive('src', 3, 'sidekick.schema');
  for (const srcPath of srcPaths) {
    candidates.push({
      files: srcPath,
      extensions,
      transform: transformImports,
    });
  }

  // matches: lib/any-folder/sidekick.schema
  //          lib/sidekick.schema
  // 2 levels in case someone does lib/db/sidekick.schema
  const libPaths = findPathsRecursive('lib', 2, 'sidekick.schema');
  for (const libPath of libPaths) {
    candidates.push({
      files: libPath,
      extensions,
      transform: transformImports,
    });
  }

  candidates.push({
    files: 'app/sidekick.schema',
    extensions,
    transform: transformImports,
  });

  return candidates;
}

export function getPermsReadCandidates(): ConfigCandidate[] {
  const existing = getEnvPermsPathWithLogging();
  if (existing) {
    return [{ files: existing, transform: transformImports }];
  }
  const extensions = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'];

  const candidates: ConfigCandidate[] = [];

  candidates.push({
    files: 'sidekick.perms',
    extensions,
    transform: transformImports,
  });

  const srcPaths = findPathsRecursive('src', 3, 'sidekick.perms');
  for (const srcPath of srcPaths) {
    candidates.push({
      files: srcPath,
      extensions,
      transform: transformImports,
    });
  }

  const libPaths = findPathsRecursive('lib', 2, 'sidekick.perms');
  for (const libPath of libPaths) {
    candidates.push({
      files: libPath,
      extensions,
      transform: transformImports,
    });
  }

  candidates.push({
    files: 'app/sidekick.perms',
    extensions,
    transform: transformImports,
  });

  return candidates;
}

export function getEmailReadCandidates(emailPath?: string): ConfigCandidate[] {
  const existing = emailPath ?? getEnvEmailPathWithLogging();
  if (existing) {
    return [{ files: existing, transform: transformImports }];
  }
  const extensions = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'];

  const candidates: ConfigCandidate[] = [];

  candidates.push({
    files: 'sidekick.email',
    extensions,
    transform: transformImports,
  });

  const srcPaths = findPathsRecursive('src', 3, 'sidekick.email');
  for (const srcPath of srcPaths) {
    candidates.push({
      files: srcPath,
      extensions,
      transform: transformImports,
    });
  }

  const libPaths = findPathsRecursive('lib', 2, 'sidekick.email');
  for (const libPath of libPaths) {
    candidates.push({
      files: libPath,
      extensions,
      transform: transformImports,
    });
  }

  candidates.push({
    files: 'app/sidekick.email',
    extensions,
    transform: transformImports,
  });

  return candidates;
}

export function getSchemaPathToWrite(existingPath?: string): string {
  if (existingPath) return existingPath;
  if (process.env.INSTANT_SCHEMA_FILE_PATH) {
    return process.env.INSTANT_SCHEMA_FILE_PATH;
  }
  if (existsSync(join(process.cwd(), 'src'))) {
    return join('src', 'sidekick.schema.ts');
  }

  return 'sidekick.schema.ts';
}

export function getPermsPathToWrite(): string {
  if (process.env.INSTANT_PERMS_FILE_PATH) {
    return process.env.INSTANT_PERMS_FILE_PATH;
  }
  if (existsSync(join(process.cwd(), 'src'))) {
    return join('src', 'sidekick.perms.ts');
  }
  return 'sidekick.perms.ts';
}

export function getEmailPathToWrite(): string {
  if (process.env.INSTANT_EMAIL_FILE_PATH) {
    return process.env.INSTANT_EMAIL_FILE_PATH;
  }
  if (existsSync(join(process.cwd(), 'src'))) {
    return join('src', 'sidekick.email.ts');
  }
  return 'sidekick.email.ts';
}
