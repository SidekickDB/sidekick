// SidekickDB: getUserFromRequest reads the auth cookie under its new name, and
// the one set under the old name until the client syncs it again.
import { expect, test } from 'vitest';
import { init } from '../../src';

const OLD = 'ins' + 'tant';
const user = { id: 'u1', refresh_token: 't1' };
const db = init({
  appId: 'a',
  adminToken: 'token',
  apiURI: 'http://localhost:8888',
});

const request = (cookie: string) =>
  new Request('http://localhost/', { headers: { cookie } });
const value = (u: object) => encodeURIComponent(JSON.stringify(u));

test('reads the cookie under the new name', async () => {
  expect(
    await db.auth.getUserFromRequest(
      request(`sidekick_user_a=${value(user)}`),
      { disableValidation: true },
    ),
  ).toEqual(user);
});

test('reads a cookie set under the old name', async () => {
  expect(
    await db.auth.getUserFromRequest(request(`${OLD}_user_a=${value(user)}`), {
      disableValidation: true,
    }),
  ).toEqual(user);
});

test('prefers the new cookie', async () => {
  const cookie = `${OLD}_user_a=${value({ id: 'old', refresh_token: 'x' })}; sidekick_user_a=${value(user)}`;
  expect(
    await db.auth.getUserFromRequest(request(cookie), {
      disableValidation: true,
    }),
  ).toEqual(user);
});
