// SidekickDB: the store's key names.
import { beforeEach, expect, test, vi } from 'vitest';

const data = new Map<string, string>();

// The installed async-storage package runs its web build here, on
// window.localStorage; back that with `data`.
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  },
};

async function loadStore() {
  vi.resetModules();
  return (await import('../src/Storage.native')).AsyncStorageStore;
}

beforeEach(() => {
  data.clear();
});

test('stores under the new name', async () => {
  const Store = await loadStore();
  const kv = new Store('a', 'kv');
  await kv.setItem('currentUser', { id: 'u' });
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u' });
  expect([...data.keys()]).toEqual(['sidekick_a_5_kv_currentUser']);
});
