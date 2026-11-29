// SidekickDB: the config app named by the /dash response, and what the
// deployment settings page says when it cannot find it.
import type { DashResponse, SidekickApp } from './types';

export function configAppOf(
  data: Pick<DashResponse, 'apps' | 'sidekick_config_app_id'>,
): SidekickApp | undefined {
  return data.apps.find((app) => app.id === data.sidekick_config_app_id);
}

export function missingConfigAppMessage(
  data: Pick<DashResponse, 'sidekick_config_app_id'>,
): string {
  return data.sidekick_config_app_id
    ? 'The config app is not available for this account.'
    : 'The server did not send its config app id (sidekick_config_app_id). Run the dashboard and the server from the same release.';
}
