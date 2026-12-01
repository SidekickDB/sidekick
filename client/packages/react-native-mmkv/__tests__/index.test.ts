// SidekickDB: the store's instance name.
import { beforeEach, expect, test, vi } from 'vitest';

const instances = new Map<string, Map<string, string>>();

vi.mock('react-native-mmkv', () => ({
  createMMKV: ({ id }: { id: string }) => {
    if (!instances.has(id)) instances.set(id, new Map());
    const data = instances.get(id)!;
    return {
      getString: (k: string) => data.get(k),
      set: (k: string, v: string) => void data.set(k, v),
    };
  },
}));

import Store from '../src/index';

beforeEach(() => {
  instances.clear();
});

test('stores under the new name', async () => {
  const kv = new Store('a', 'kv');
  await kv.setItem('currentUser', { id: 'u' });
  expect(await kv.getItem('currentUser')).toEqual({ id: 'u' });
  expect([...instances.keys()]).toEqual(['sidekick-a-kv']);
});
