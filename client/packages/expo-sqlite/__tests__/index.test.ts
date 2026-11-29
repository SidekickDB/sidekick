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
    async clearAsync() {
      this.data().clear();
      return true;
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
  // The app writes under the new name before the next start.
  await kv.setItem('lastSeen', 1);

  const next = new Store('a', 'kv');
  expect(await next.getItem('currentUser')).toEqual({ id: 'u1' });
  expect(await next.getItem('pendingMutations')).toEqual([
    ['ev1', { op: 'transact' }],
  ]);
  expect(await next.getItem('lastSeen')).toBe(1);
  expect(files.has(`${OLD}-a-kv`)).toBe(false);
});

test('an old database written again after a downgrade is merged', async () => {
  files.set(`${OLD}-a-kv`, oldDb());
  await new Store('a', 'kv').getItem('currentUser');

  files.set(
    `${OLD}-a-kv`,
    new Map([
      ['pendingMutations', JSON.stringify([['ev2', { op: 'transact' }]])],
    ]),
  );
  const next = new Store('a', 'kv');
  expect(await next.getItem('pendingMutations')).toEqual([
    ['ev1', { op: 'transact' }],
    ['ev2', { op: 'transact' }],
  ]);
  expect(files.has(`${OLD}-a-kv`)).toBe(false);
});

test('an unreadable value is left out and the rest moves', async () => {
  files.set(
    `${OLD}-a-kv`,
    new Map([
      ['broken', '{not json'],
      ['currentUser', JSON.stringify({ id: 'u1' })],
    ]),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const kv = new Store('a', 'kv');
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u1' });
  expect(files.has(`${OLD}-a-kv`)).toBe(false);
});

test('leaves no file under the old name when there was none', async () => {
  const kv = new Store('a', 'kv');
  await kv.setItem('currentUser', { id: 'u' });
  expect([...files.keys()]).toEqual(['sidekick-a-kv']);
});
