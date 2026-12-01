// SidekickDB: getUserFromRequest reads the auth cookie under its new name.
import { expect, test } from 'vitest';
import { init } from '../../src';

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
