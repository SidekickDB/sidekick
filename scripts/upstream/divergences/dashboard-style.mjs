export default {
  title: "Dashboard style: Solid Glass",
  resolve:
    "Keep the `@import './sidekick-glass.css'` line at the top of client/www/styles/globals.css and the " +
    "useSidekickGlass() calls in components/dash/MainDashLayout.tsx, pages/_devtool/index.tsx and the two OAuth pages " +
    "(pages/dash/oauth/callback.tsx, pages/platform/oauth/start.tsx); take " +
    "upstream's other changes in those files. The style itself is in SidekickDB's own files " +
    "(styles/dashboard.css, styles/solid-glass/, styles/sidekick-glass.css, lib/hooks/useSidekickGlass.ts, components/shadcn/ui/, " +
    "components/hooks/use-mobile.ts), " +
    "which upstream does not have. If upstream " +
    "adds a page that mounts neither, and it belongs to the dashboard, call the hook there too. " +
    "client/www, packages/components, sandbox/react-nextjs and sandbox/task-tracker are on React 19: keep it, replace an " +
    "upstream dependency whose peer range ends at React 18, use copy() from copy-to-clipboard instead " +
    "of react-copy-to-clipboard, keep react in the Expo sandbox metro.config.js singletons while that app is on React 18, " +
    "and regenerate client/pnpm-lock.yaml instead of merging it. client/www/components.json stays SidekickDB's (base-nova, " +
    "aliases on components/shadcn/ui; never run shadcn init there), and the Solid Glass dependencies stay in client/www/package.json. " +
    "Never edit styles/solid-glass/solid-glass.css: update it only with the shadcn CLI at a new commit, with its sha256 in " +
    "__tests__/sidekick-glass.test.ts. Keep the license copies in client/Dockerfile.www. " +
    "Dashboard files (client/www/components/dash, components/admin, pages/dash, pages/_devtool, pages/platform) import " +
    "their controls from @/components/dash/ui, not @/components/ui or ../ui: keep that, point new upstream imports " +
    "there too, and add a " +
    "control or prop upstream starts using to components/dash/ui/ instead of changing components/ui.tsx. " +
    "No dashboard file imports components/dash/ui/legacy.ts any more: port an upstream tooltip or menu to the stock " +
    "parts, never to legacy.ts. The org and user settings screens " +
    "(pages/dash/org.tsx, pages/dash/user-settings.tsx, components/dash/Invites.tsx, components/dash/org-management/) " +
    "are on the stock parts: port upstream's changes to them by hand onto that markup; keep sm:max-w-[400px] on " +
    "MemberMenu's Change Role dialog. The app home, new app and onboarding screens (the app home and HomeButton in " +
    "pages/dash/index.tsx, pages/dash/new.tsx, components/dash/Onboarding.tsx, HomeStartGuide.tsx and " +
    "BackToAppsButton.tsx) are on the stock card, table and item: port upstream's changes there by hand, and keep " +
    "the texts, placeholders and button names that scripts/bench/self-hosted/browser.mjs uses. " +
    "useDarkMode lives in components/dash/darkMode.ts (DarkModeToggle.tsx re-exports it): port upstream changes to it there. " +
    "Screens already on the stock parts (components/dash/AppAuth.tsx, components/dash/auth/, OAuthApps.tsx, " +
    "AuthorizedOAuthAppsScreen.tsx, PersonalAccessTokensScreen.tsx, Billing.tsx, components/admin/AdminPage.tsx): port " +
    "upstream's markup changes onto those parts and the colour tokens, with no grey classes or Heroicons. Their destructive " +
    "buttons, and the Deny button in components/dash/CLILoginDialog.tsx, carry text-red-800 dark:text-red-300 until the " +
    "destructive token is fixed: keep those classes on upstream's destructive buttons there. Keep also the other red " +
    "classes of that stopgap: hover:text-red-800 dark:hover:text-red-300 on the Revoke row action and dark:text-red-300 on " +
    "the red-600 Clear app and Delete app dialog headings in components/admin/AdminPage.tsx, and hover:text-red-900 " +
    "dark:hover:text-red-300 on the tokens' Delete in PersonalAccessTokensScreen.tsx, instead of upstream's " +
    "hover:text-destructive or plain text-red-600. " +
    "The backup download lives in components/dash/BackupDownloadDialog.tsx and MainDashLayout.tsx mounts its dialog: keep " +
    "BackupDownloadProvider out of pages/_app.tsx and port upstream changes to the download into that module. Backups.tsx, " +
    "Webhooks.tsx, WebhookEvents.tsx and explorer/QueryInspector.tsx are on the stock parts: port upstream changes to them by hand. " +
    "The dashboard frame (components/dash/Auth.tsx, MainDashLayout.tsx, ProfilePanel.tsx, TopBar.tsx, the frame and app " +
    "picker in pages/dash/index.tsx, pages/_devtool/index.tsx and the two OAuth pages) is on the stock sidebar, popover, " +
    "combobox and card: port upstream changes there by hand, and keep the cleanup in MainDashLayout.tsx that removes the " +
    "dark class from <html> on unmount (useDarkModeClass in components/dash/darkMode.ts, which the two OAuth pages " +
    "call with useDarkModeSetting so they follow the dark mode setting outside /dash). " +
    "Perms.tsx, Sandbox.tsx and Schema.tsx (under client/www/components/dash) are on the stock parts and Solid Glass's token " +
    "classes: port upstream changes to their markup by hand, without grey or white colour classes, Heroicons or Headless UI.",
};
