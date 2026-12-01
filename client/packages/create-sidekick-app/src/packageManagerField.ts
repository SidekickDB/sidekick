import { type PackageJson } from 'type-fest';
import type { PackageManager } from './utils/getUserPkgManager.js';

// SidekickDB: the starters carry the `packageManager` of their example
// (pnpm). A new project states the manager that scaffolds it instead, or
// none for bun: Corepack does not manage bun and bun does not read the field.
// The version comes from npm_config_user_agent (`pnpm/10.17.0 npm/? node/...`)
// when it names that manager, so a Corepack shim answering `-v` with the
// template's version (or refusing, for yarn) is never asked.
const USER_AGENT = /^([a-z]+)\/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\s|$)/;

export const versionFromUserAgent = (
  pkgManager: PackageManager,
  userAgent: string | undefined,
): string | null => {
  const match = userAgent?.match(USER_AGENT);
  return match?.[1] === pkgManager ? (match[2] ?? null) : null;
};

export const setPackageManagerField = async (
  pkgJson: PackageJson,
  pkgManager: PackageManager,
  userAgent: string | undefined,
  readVersion: () => Promise<string>,
): Promise<PackageJson> => {
  if (pkgManager === 'bun') {
    delete pkgJson.packageManager;
    return pkgJson;
  }
  const version =
    versionFromUserAgent(pkgManager, userAgent) ?? (await readVersion());
  pkgJson.packageManager = `${pkgManager}@${version}`;
  return pkgJson;
};
