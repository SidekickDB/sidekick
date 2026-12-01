// SidekickDB: the store's database name.
import { beforeEach, expect, test, vi } from 'vitest';

const files = new Map<string, Map<string, string>>();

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
  },
}));

import Store from '../src/index';

beforeEach(() => {
  files.clear();
});

test('stores under the new name', async () => {
  const kv = new Store('a', 'kv');
  await kv.setItem('currentUser', { id: 'u' });
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u' });
  expect([...files.keys()]).toEqual(['sidekick-a-kv']);
});
