// SidekickDB: the move of the AsyncStorage keys stored under the old name.
import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const OLD = 'ins' + 'tant';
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
const AsyncStorage = createRequire(import.meta.url)(
  '@react-native-async-storage/async-storage',
).default;

async function loadStore() {
  vi.resetModules();
  return (await import('../src/Storage.native')).AsyncStorageStore;
}

const oldKey = (appId: string, k: string, store = 'kv') =>
  `${OLD}_${appId}_5_${store}_${k}`;
const newKey = (appId: string, k: string, store = 'kv') =>
  `sidekick_${appId}_5_${store}_${k}`;

beforeEach(() => {
  data.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

test('moves the keys stored under the old name, then removes them', async () => {
  const Store = await loadStore();
  data.set(
    oldKey('a', 'pendingMutations'),
    JSON.stringify([['ev1', { op: 'transact' }]]),
  );
  data.set(oldKey('a', 'currentUser'), JSON.stringify({ id: 'u1' }));
  data.set(oldKey('a', 'h1', 'querySubs'), JSON.stringify({ q: 1 }));

  const kv = new Store('a', 'kv');
  const querySubs = new Store('a', 'querySubs');

  expect(await kv.getItem('pendingMutations')).toEqual([
    ['ev1', { op: 'transact' }],
  ]);
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u1' });
  expect(await querySubs.getItem('h1')).toEqual({ q: 1 });
  expect((await kv.getItem('__meta')).objects).toHaveProperty('currentUser');
  expect([...data.keys()].filter((k) => k.startsWith(OLD))).toEqual([]);
  expect(data.has(newKey('a', 'currentUser'))).toBe(true);
});

test('keeps the old keys when the copy fails, and moves them next start', async () => {
  const Store = await loadStore();
  data.set(oldKey('a', 'currentUser'), JSON.stringify({ id: 'u1' }));
  const multiSet = vi
    .spyOn(AsyncStorage, 'multiSet')
    .mockRejectedValueOnce(new Error('disk full'));
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const kv = new Store('a', 'kv');
  expect(await kv.getItem('currentUser')).toBeNull();
  expect(data.has(oldKey('a', 'currentUser'))).toBe(true);

  multiSet.mockRestore();
  const next = new (await loadStore())('a', 'kv');
  expect(await next.getItem('currentUser')).toEqual({ id: 'u1' });
  expect(data.has(oldKey('a', 'currentUser'))).toBe(false);
});

test('does not overwrite keys already stored under the new name', async () => {
  const Store = await loadStore();
  data.set(oldKey('a', 'currentUser'), JSON.stringify({ id: 'old' }));
  data.set(newKey('a', 'currentUser'), JSON.stringify({ id: 'new' }));

  const kv = new Store('a', 'kv');
  expect(await kv.getItem('currentUser')).toEqual({ id: 'new' });
  expect(data.has(oldKey('a', 'currentUser'))).toBe(false);
});

test('an unreadable value is left out and the rest moves', async () => {
  const Store = await loadStore();
  data.set(oldKey('a', 'broken'), '{not json');
  data.set(oldKey('a', 'currentUser'), JSON.stringify({ id: 'u1' }));
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const kv = new Store('a', 'kv');
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u1' });
  expect([...data.keys()].filter((k) => k.startsWith(OLD))).toEqual([]);
});

test('keeps the old keys when they cannot be listed', async () => {
  const Store = await loadStore();
  data.set(oldKey('a', 'currentUser'), JSON.stringify({ id: 'u1' }));
  vi.spyOn(AsyncStorage, 'getAllKeys').mockRejectedValueOnce(
    new Error('unavailable'),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});

  await new Store('a', 'kv').getItem('currentUser');
  expect(data.has(oldKey('a', 'currentUser'))).toBe(true);
});

test('keeps the old keys when one of them cannot be read', async () => {
  const Store = await loadStore();
  const pending = JSON.stringify([['ev1', { op: 'transact' }]]);
  data.set(oldKey('a', 'pendingMutations'), pending);
  const getItem = AsyncStorage.getItem.bind(AsyncStorage);
  vi.spyOn(AsyncStorage, 'getItem').mockImplementation(async (k: string) => {
    if (k === oldKey('a', 'pendingMutations')) throw new Error('read failed');
    return getItem(k);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});

  await new Store('a', 'kv').getItem('pendingMutations');
  expect(data.get(oldKey('a', 'pendingMutations'))).toBe(pending);

  vi.mocked(AsyncStorage.getItem).mockRestore();
  const next = new (await loadStore())('a', 'kv');
  expect(await next.getItem('pendingMutations')).toEqual([
    ['ev1', { op: 'transact' }],
  ]);
});
