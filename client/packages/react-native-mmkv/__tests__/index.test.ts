// SidekickDB: the move of the MMKV instance stored under the old name.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const OLD = 'ins' + 'tant';
const instances = new Map<string, Map<string, string>>();

vi.mock('react-native-mmkv', () => ({
  existsMMKV: (id: string) => instances.has(id),
  deleteMMKV: (id: string) => instances.delete(id),
  createMMKV: ({ id }: { id: string }) => {
    if (!instances.has(id)) instances.set(id, new Map());
    const data = () => instances.get(id) ?? new Map<string, string>();
    return {
      getString: (k: string) => data().get(k),
      set: (k: string, v: string) => void data().set(k, v),
      remove: (k: string) => data().delete(k),
      getAllKeys: () => [...data().keys()],
      clearAll: () => data().clear(),
    };
  },
}));

import Store from '../src/index';

beforeEach(() => {
  instances.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

test('moves the old instance, then deletes it', async () => {
  instances.set(
    `${OLD}-a-kv`,
    new Map([
      ['pendingMutations', JSON.stringify([['ev1', { op: 'transact' }]])],
      ['currentUser', JSON.stringify({ id: 'u1' })],
    ]),
  );

  const kv = new Store('a', 'kv');

  expect(await kv.getItem('pendingMutations')).toEqual([
    ['ev1', { op: 'transact' }],
  ]);
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u1' });
  expect(instances.has(`${OLD}-a-kv`)).toBe(false);
  expect(instances.has('sidekick-a-kv')).toBe(true);
});

test('keeps values already stored under the new name', async () => {
  instances.set(
    `${OLD}-a-kv`,
    new Map([['currentUser', JSON.stringify({ id: 'old' })]]),
  );
  instances.set(
    'sidekick-a-kv',
    new Map([['currentUser', JSON.stringify({ id: 'new' })]]),
  );

  const kv = new Store('a', 'kv');
  expect(await kv.getItem('currentUser')).toEqual({ id: 'new' });
});

test('creates nothing under the old name when there is none', async () => {
  const kv = new Store('a', 'kv');
  await kv.setItem('currentUser', { id: 'u' });
  expect([...instances.keys()]).toEqual(['sidekick-a-kv']);
});
