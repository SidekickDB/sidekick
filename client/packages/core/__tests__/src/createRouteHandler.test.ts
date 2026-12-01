// SidekickDB: the route handler sets the auth cookie under its new name.
import { expect, test } from 'vitest';
import { createSidekickRouteHandler } from '../../src';

const handler = createSidekickRouteHandler({ appId: 'a' });
const user = { id: 'u1', refresh_token: 't1' };

const post = (body: object) =>
  handler.POST(
    new Request('http://localhost/api/sidekick', {
      method: 'POST',
      body: JSON.stringify({ type: 'sync-user', appId: 'a', ...body }),
    }),
  );

const attributes = 'Path=/; HttpOnly; Secure; SameSite=Strict';

test('sets the cookie under the new name', async () => {
  const res = await post({ user });
  expect(res.headers.getSetCookie()).toEqual([
    `sidekick_user_a=${encodeURIComponent(JSON.stringify(user))}; ${attributes}; Max-Age=604800`,
  ]);
});

test('signing out clears it', async () => {
  const res = await post({ user: null });
  expect(res.headers.getSetCookie()).toEqual([
    `sidekick_user_a=; ${attributes}; Max-Age=-1`,
  ]);
});
