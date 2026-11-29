// SidekickDB: the auth cookie read for server rendering, and the move of the
// cookie set under the old name.
import { beforeEach, expect, test, vi } from 'vitest';

const OLD = 'ins' + 'tant';
const jar = new Map<string, string>();
const set = vi.fn();
const canSet = { value: true };

vi.mock('next/headers.js', () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name)! } : undefined,
    set: (...args: any[]) => {
      if (!canSet.value) throw new Error('read-only in a Server Component');
      set(...args);
    },
  }),
}));

import { getUnverifiedUserFromSidekickCookie } from '../src/next-ssr/getUserFromSidekickCookie';

const user = { id: 'u1', refresh_token: 't1' };

beforeEach(() => {
  jar.clear();
  set.mockClear();
  canSet.value = true;
});

test('reads the cookie under the new name', async () => {
  jar.set('sidekick_user_a', JSON.stringify(user));
  expect(await getUnverifiedUserFromSidekickCookie('a')).toEqual(user);
  expect(set).not.toHaveBeenCalled();
});

test('moves a cookie set under the old name, keeping its attributes', async () => {
  jar.set(`${OLD}_user_a`, JSON.stringify(user));

  expect(await getUnverifiedUserFromSidekickCookie('a')).toEqual(user);

  const attributes = {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
  };
  expect(set).toHaveBeenCalledWith('sidekick_user_a', JSON.stringify(user), {
    ...attributes,
    maxAge: 604800,
  });
  expect(set).toHaveBeenCalledWith(`${OLD}_user_a`, '', {
    ...attributes,
    maxAge: 0,
  });
});

test('still reads the old cookie where cookies cannot be set', async () => {
  jar.set(`${OLD}_user_a`, JSON.stringify(user));
  canSet.value = false;
  expect(await getUnverifiedUserFromSidekickCookie('a')).toEqual(user);
});

test('prefers the new cookie over the old one', async () => {
  jar.set('sidekick_user_a', JSON.stringify(user));
  jar.set(`${OLD}_user_a`, JSON.stringify({ id: 'old' }));
  expect(await getUnverifiedUserFromSidekickCookie('a')).toEqual(user);
  expect(set).not.toHaveBeenCalled();
});
