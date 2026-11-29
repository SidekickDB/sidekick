// SidekickDB: the dashboard moves the localStorage keys it stored under the
// old name.
import { expect, test } from 'vitest';
import { moveOldLocalStorageKeys } from '../lib/config';

const OLD = '__ins' + 'tant';

function memoryStorage(entries: Record<string, string>) {
  const data = new Map(Object.entries(entries));
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  // Object.keys(localStorage) lists the stored keys.
  return new Proxy(storage, {
    ownKeys: () => [...data.keys()],
    getOwnPropertyDescriptor: (_t, k) =>
      data.has(k as string)
        ? { enumerable: true, configurable: true, value: data.get(k as string) }
        : undefined,
  }) as unknown as Storage;
}

test('moves flags, auth tokens and explorer keys, keeping newer values', () => {
  const storage = memoryStorage({
    [`${OLD}__flag__x`]: 'true',
    [`${OLD}__authTokens`]: '["t"]',
    [`${OLD}:explorer-saved-queries:app`]: '[1]',
    [`${OLD}:explorer-query-history:app`]: '[old]',
    '__sidekick:explorer-query-history:app': '[new]',
    devBackend: 'true',
  });

  moveOldLocalStorageKeys(storage);

  expect(Object.keys(storage).sort()).toEqual([
    '__sidekick:explorer-query-history:app',
    '__sidekick:explorer-saved-queries:app',
    '__sidekick__authTokens',
    '__sidekick__flag__x',
    'devBackend',
  ]);
  expect(storage.getItem('__sidekick:explorer-query-history:app')).toBe(
    '[new]',
  );
  expect(storage.getItem('__sidekick__flag__x')).toBe('true');
});
