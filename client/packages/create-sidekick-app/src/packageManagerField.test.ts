import { describe, expect, it } from 'vitest';
import {
  setPackageManagerField,
  versionFromUserAgent,
} from './packageManagerField.js';
import type { PackageManager } from './utils/getUserPkgManager.js';

const templateField =
  'pnpm@10.17.0+sha512.fce8a3dd29a4ed2ec566fb53efbb04d8c44a0f05bc6f24a73046910fb9c3ce7afa35a0980500668fa3573345bd644644fa98338fa168235c80f4aa17aa17fbef';

const templates = {
  'with the pnpm field': () => ({
    name: 'vite-react',
    scripts: { dev: 'vite' },
    packageManager: templateField,
  }),
  'without the field': () => ({
    name: 'bun-react',
    scripts: { dev: 'bun dev' },
  }),
};

const userAgents: Record<PackageManager, string> = {
  npm: 'npm/10.9.2 node/v22.14.0 darwin arm64 workspaces/false',
  pnpm: 'pnpm/9.15.4 npm/? node/v22.14.0 darwin arm64',
  yarn: 'yarn/1.22.22 npm/? node/v22.14.0 darwin arm64',
  bun: 'bun/1.3.13 npm/? node/v24.3.0 darwin arm64',
};

const expected: Record<PackageManager, string | undefined> = {
  npm: 'npm@10.9.2',
  pnpm: 'pnpm@9.15.4',
  yarn: 'yarn@1.22.22',
  bun: undefined,
};

const notCalled = async (): Promise<string> => {
  throw new Error('the version should come from the user agent');
};

describe('setPackageManagerField', () => {
  describe.each(Object.entries(templates))('a template %s', (_, template) => {
    it.each(Object.keys(userAgents) as PackageManager[])(
      'scaffolded with %s',
      async (pkgManager) => {
        const pkgJson = await setPackageManagerField(
          template(),
          pkgManager,
          userAgents[pkgManager],
          notCalled,
        );
        expect(pkgJson.packageManager).toBe(expected[pkgManager]);
        expect('packageManager' in pkgJson).toBe(pkgManager !== 'bun');
        expect(pkgJson.scripts).toEqual(template().scripts);
      },
    );
  });

  it('asks the manager for its version without a matching user agent', async () => {
    const pkgJson = await setPackageManagerField(
      templates['with the pnpm field'](),
      'npm',
      undefined,
      async () => '11.0.0',
    );
    expect(pkgJson.packageManager).toBe('npm@11.0.0');
  });

  it('removes the field for bun when another manager ran the tool', async () => {
    const pkgJson = await setPackageManagerField(
      templates['with the pnpm field'](),
      'bun',
      userAgents.npm,
      notCalled,
    );
    expect('packageManager' in pkgJson).toBe(false);
  });
});

describe('versionFromUserAgent', () => {
  it.each([
    ['pnpm', 'pnpm/10.17.0 npm/? node/v22.14.0 darwin arm64', '10.17.0'],
    ['yarn', 'yarn/4.9.1 npm/? node/v22.14.0 darwin arm64', '4.9.1'],
    ['npm', 'npm/11.0.0-pre.1 node/v22.14.0 linux x64', '11.0.0-pre.1'],
    ['npm', 'pnpm/10.17.0 npm/? node/v22.14.0 darwin arm64', null],
    ['npm', 'npm/? node/v22.14.0 darwin arm64', null],
    ['npm', undefined, null],
  ] as const)('%s from %s', (pkgManager, userAgent, version) => {
    expect(versionFromUserAgent(pkgManager, userAgent)).toBe(version);
  });
});
