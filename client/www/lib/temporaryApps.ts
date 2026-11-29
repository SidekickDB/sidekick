// SidekickDB: whether temporary apps are on, as the server decides it
// (sidekick.flags/ephemeral-apps-enabled?): a stored true or false decides;
// no stored value, or one that is not a boolean, means the server's default.
export function temporaryAppsEnabled(
  storedValue: unknown,
  serverDefault: boolean,
): boolean {
  return typeof storedValue === 'boolean' ? storedValue : serverDefault;
}
