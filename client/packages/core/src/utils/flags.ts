let devBackend = false;
let sidekickLogs = false;
let devtoolLocalDashboard = false;

if (
  typeof window !== 'undefined' &&
  typeof window.localStorage !== 'undefined'
) {
  devBackend = !!window.localStorage.getItem('devBackend');
  sidekickLogs = !!window.localStorage.getItem('__sidekickLogging');
  devtoolLocalDashboard = !!window.localStorage.getItem('__devtoolLocalDash');
}

export { devBackend, sidekickLogs, devtoolLocalDashboard };
