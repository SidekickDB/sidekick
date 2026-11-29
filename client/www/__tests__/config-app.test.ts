// SidekickDB: the deployment settings page finds the config app by the
// sidekick_config_app_id key of the /dash response.
import { expect, test } from 'vitest';
import { configAppOf, missingConfigAppMessage } from '../lib/configApp';

const apps = [{ id: 'a' }, { id: 'config' }] as any;

test('the key names the config app', () => {
  expect(configAppOf({ apps, sidekick_config_app_id: 'config' })?.id).toBe(
    'config',
  );
  expect(configAppOf({ apps, sidekick_config_app_id: 'other' })).toBe(
    undefined,
  );
});

test('a response without the key says the releases differ', () => {
  // The key upstream used, spelled in two parts so that the rename rules
  // leave this old-release response alone.
  const old = { apps, ['inst' + 'ant_config_app_id']: 'config' } as any;
  expect(configAppOf(old)).toBe(undefined);
  expect(missingConfigAppMessage(old)).toMatch(/same release/);
  expect(missingConfigAppMessage({ sidekick_config_app_id: 'other' })).toBe(
    'The config app is not available for this account.',
  );
});
