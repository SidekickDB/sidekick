// SidekickDB: Deployment Settings shows temporary apps the way the server
// decides them.
import { expect, test } from 'vitest';
import { temporaryAppsEnabled } from '../lib/temporaryApps';

test('a stored true or false decides', () => {
  expect(temporaryAppsEnabled(true, false)).toBe(true);
  expect(temporaryAppsEnabled(false, true)).toBe(false);
});

test('no stored value, or one that is not a boolean, means the default', () => {
  for (const stored of [undefined, null, 'false', 'true', 0, 1, {}]) {
    expect(temporaryAppsEnabled(stored, true)).toBe(true);
    expect(temporaryAppsEnabled(stored, false)).toBe(false);
  }
});
