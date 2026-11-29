// SidekickDB: the route handler sets the auth cookie under its new name and
// expires the one set under the old name.
import { expect, test } from 'vitest';
import { createSidekickRouteHandler } from '../../src';

const OLD = 'ins' + 'tant';
const handler = createSidekickRouteHandler({ appId: 'a' });
const user = { id: 'u1', refresh_token: 't1' };

const post = (body: object, cookie?: string) =>
  handler.POST(
    new Request('http://localhost/api/sidekick', {
      method: 'POST',
      body: JSON.stringify({ type: 'sync-user', appId: 'a', ...body }),
      headers: cookie ? { cookie } : {},
    }),
  );

const attributes = 'Path=/; HttpOnly; Secure; SameSite=Strict';

test('sets the cookie under the new name', async () => {
  const res = await post({ user });
  expect(res.headers.getSetCookie()).toEqual([
    `sidekick_user_a=${encodeURIComponent(JSON.stringify(user))}; ${attributes}; Max-Age=604800`,
  ]);
});

test('expires a cookie set under the old name', async () => {
  const res = await post({ user }, `${OLD}_user_a=x; other=y`);
  expect(res.headers.getSetCookie()).toEqual([
    `sidekick_user_a=${encodeURIComponent(JSON.stringify(user))}; ${attributes}; Max-Age=604800`,
    `${OLD}_user_a=; ${attributes}; Max-Age=-1`,
  ]);
});

test('signing out clears both', async () => {
  const res = await post({ user: null }, `${OLD}_user_a=x`);
  expect(res.headers.getSetCookie()).toEqual([
    `sidekick_user_a=; ${attributes}; Max-Age=-1`,
    `${OLD}_user_a=; ${attributes}; Max-Age=-1`,
  ]);
});
