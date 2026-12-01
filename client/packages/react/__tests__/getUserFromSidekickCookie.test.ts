// SidekickDB: the auth cookie read for server rendering.
import { beforeEach, expect, test, vi } from 'vitest';

const jar = new Map<string, string>();

vi.mock('next/headers.js', () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name)! } : undefined,
  }),
}));

import { getUnverifiedUserFromSidekickCookie } from '../src/next-ssr/getUserFromSidekickCookie';

const user = { id: 'u1', refresh_token: 't1' };

beforeEach(() => {
  jar.clear();
});

test('reads the cookie under the new name', async () => {
  jar.set('sidekick_user_a', JSON.stringify(user));
  expect(await getUnverifiedUserFromSidekickCookie('a')).toEqual(user);
});
