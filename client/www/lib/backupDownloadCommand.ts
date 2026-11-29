// SidekickDB: the `sidekick-cli backup download` invocation that matches a
// backup in the dashboard. It always names the dashboard's server, since the
// CLI has no hosted default to fall back to.
export function backupDownloadCommand(
  apiURI: string,
  backupId: string,
  appId: string,
): string {
  return `SIDEKICK_CLI_API_URI='${apiURI}' npx @sidekickdb/cli@latest backup download ${backupId} --app ${appId}`;
}
