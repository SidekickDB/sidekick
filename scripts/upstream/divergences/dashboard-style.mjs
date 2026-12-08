export default {
  title: "Dashboard style: Solid Glass",
  resolve:
    "The dashboard UI is SidekickDB's fork on shadcn/ui Base UI components with Solid Glass: client/www/components/dash, " +
    "components/admin, pages/dash, pages/_devtool and pages/platform (the pages that mount components/dash/MainDashLayout.tsx, " +
    "the devtool and the two OAuth pages). Port upstream changes to those files by hand onto the stock parts and Solid Glass's " +
    "colour tokens, with no grey colour classes, Heroicons, Radix, Headless UI or old controls: " +
    "client/www/__tests__/dash-guard.test.ts fails otherwise. Imports of @/components/ui (or ../ui) there become " +
    "@/components/dash/ui, also in new upstream files; add a control or prop upstream starts using to components/dash/ui/ " +
    "instead of changing components/ui.tsx. If upstream changes Content, the headings, Divider, Copytext, the editors or Fence " +
    "in packages/components/src/components/ui.tsx, port it to components/dash/ui/content.tsx or code.tsx too. " +
    "Keep the useSidekickGlass() calls in components/dash/MainDashLayout.tsx, pages/_devtool/index.tsx, " +
    "pages/dash/oauth/callback.tsx and pages/platform/oauth/start.tsx, and call it on a new upstream dashboard page that does " +
    "not mount MainDashLayout. The style itself is in SidekickDB's own files (styles/dashboard.css, styles/solid-glass/, " +
    "lib/hooks/useSidekickGlass.ts, components/dash/ui/, components/shadcn/ui/, components/hooks/use-mobile.ts), which " +
    "upstream does not have. Keep components/icons/UserSettingsIcon.tsx deleted. " +
    "client/www, packages/components, sandbox/react-nextjs and sandbox/task-tracker are on React 19: keep it, replace an " +
    "upstream dependency whose peer range ends at React 18, use copy() from copy-to-clipboard instead " +
    "of react-copy-to-clipboard, keep react in the Expo sandbox metro.config.js singletons while that app is on React 18, " +
    "and regenerate client/pnpm-lock.yaml instead of merging it. client/www/components.json stays SidekickDB's (base-nova, " +
    "aliases on components/shadcn/ui; never run shadcn init there), and the Solid Glass dependencies stay in client/www/package.json. " +
    "Never edit styles/solid-glass/solid-glass.css: update it only with the shadcn CLI at a new commit, with its sha256 in " +
    "__tests__/sidekick-glass.test.ts. Keep the license copies in client/Dockerfile.www. " +
    "The backup download lives in components/dash/BackupDownloadDialog.tsx and MainDashLayout.tsx mounts its dialog: keep " +
    "BackupDownloadProvider out of pages/_app.tsx and port upstream changes to the download into that module. " +
    "useDarkMode lives in components/dash/darkMode.ts (DarkModeToggle.tsx re-exports it): port upstream changes to it there. " +
    "Keep the cleanup in MainDashLayout.tsx that removes the dark class from <html> on unmount (useDarkModeClass in " +
    "components/dash/darkMode.ts, which the two OAuth pages call with useDarkModeSetting), the sidebar provider's Ctrl/Cmd+B " +
    "guard, sm:max-w-[400px] on MemberMenu's Change Role dialog, and the texts, placeholders and button names that " +
    "scripts/bench/self-hosted/browser.mjs uses. Destructive buttons on the auth, OAuth apps, tokens and admin screens, and the " +
    "Deny button in components/dash/CLILoginDialog.tsx, carry text-red-800 dark:text-red-300 until the destructive token is " +
    "fixed: keep those classes on upstream's destructive buttons there. Keep also the other red classes of that stopgap: " +
    "hover:text-red-800 dark:hover:text-red-300 on the Revoke row action (upstream: hover:text-red-500 dark:hover:text-red-400) " +
    "and dark:text-red-300 on the red-600 Clear app and Delete app dialog headings in components/admin/AdminPage.tsx, and " +
    "hover:text-red-900 dark:hover:text-red-300 on the tokens' Delete in PersonalAccessTokensScreen.tsx.",
};
