let devBackend = false;
let sidekickLogs = false;
let devtoolLocalDashboard = false;

if (
  typeof window !== 'undefined' &&
  typeof window.localStorage !== 'undefined'
) {
  devBackend = !!window.localStorage.getItem('devBackend');
  // SidekickDB: one-time migration of the flag set under the old name.
  try {
    const oldKey = '__instantLogging';
    const old = window.localStorage.getItem(oldKey);
    if (old !== null) {
      if (window.localStorage.getItem('__sidekickLogging') === null) {
        window.localStorage.setItem('__sidekickLogging', old);
      }
      window.localStorage.removeItem(oldKey);
    }
  } catch (_e) {}
  sidekickLogs = !!window.localStorage.getItem('__sidekickLogging');
  devtoolLocalDashboard = !!window.localStorage.getItem('__devtoolLocalDash');
}

export { devBackend, sidekickLogs, devtoolLocalDashboard };
