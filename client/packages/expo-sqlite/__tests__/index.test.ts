// SidekickDB: the move of the Expo SQLite database stored under the old name.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const OLD = 'ins' + 'tant';
const files = new Map<string, Map<string, string>>();
const failMultiSet = { next: false };

vi.mock('expo-sqlite', () => ({
  deleteDatabaseAsync: async (name: string) => void files.delete(name),
}));

vi.mock('expo-sqlite/kv-store', () => ({
  SQLiteStorage: class {
    constructor(private name: string) {}
    data() {
      if (!files.has(this.name)) files.set(this.name, new Map());
      return files.get(this.name)!;
    }
    async getItemAsync(k: string) {
      return this.data().get(k) ?? null;
    }
    async setItemAsync(k: string, v: string) {
      this.data().set(k, v);
    }
    async removeItemAsync(k: string) {
      return this.data().delete(k);
    }
    async getAllKeysAsync() {
      return [...this.data().keys()];
    }
    async multiSet(pairs: Array<[string, string]>) {
      if (failMultiSet.next) {
        failMultiSet.next = false;
        throw new Error('disk full');
      }
      for (const [k, v] of pairs) this.data().set(k, v);
    }
    async closeAsync() {}
  },
}));

import Store from '../src/index';

beforeEach(() => {
  files.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const oldDb = () =>
  new Map([
    ['pendingMutations', JSON.stringify([['ev1', { op: 'transact' }]])],
    ['currentUser', JSON.stringify({ id: 'u1' })],
  ]);

test('moves the old database, then deletes it', async () => {
  files.set(`${OLD}-a-kv`, oldDb());

  const kv = new Store('a', 'kv');

  expect(await kv.getItem('pendingMutations')).toEqual([
    ['ev1', { op: 'transact' }],
  ]);
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u1' });
  expect([...files.keys()]).toEqual(['sidekick-a-kv']);
});

test('keeps the old database when the copy fails, and moves it next start', async () => {
  files.set(`${OLD}-a-kv`, oldDb());
  failMultiSet.next = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const kv = new Store('a', 'kv');
  expect(await kv.getItem('currentUser')).toBeNull();
  expect(files.has(`${OLD}-a-kv`)).toBe(true);

  const next = new Store('a', 'kv');
  expect(await next.getItem('currentUser')).toEqual({ id: 'u1' });
  expect(files.has(`${OLD}-a-kv`)).toBe(false);
});

test('leaves no file under the old name when there was none', async () => {
  const kv = new Store('a', 'kv');
  await kv.setItem('currentUser', { id: 'u' });
  expect([...files.keys()]).toEqual(['sidekick-a-kv']);
});
