export default {
  title: "Dashboard style: Solid Glass",
  resolve:
    "Keep the `@import './sidekick-glass.css'` line at the top of client/www/styles/globals.css and the " +
    "useSidekickGlass() calls in components/dash/MainDashLayout.tsx and pages/_devtool/index.tsx; take " +
    "upstream's other changes in those files. The style itself is in SidekickDB's own files " +
    "(styles/sidekick-glass.css, lib/hooks/useSidekickGlass.ts), which upstream does not have. If upstream " +
    "adds a page that mounts neither, and it belongs to the dashboard, call the hook there too. " +
    "client/www, packages/components, sandbox/react-nextjs and sandbox/task-tracker are on React 19: keep it, replace an " +
    "upstream dependency whose peer range ends at React 18, use copy() from copy-to-clipboard instead " +
    "of react-copy-to-clipboard, keep react in the Expo sandbox metro.config.js singletons while that app is on React 18, " +
    "and regenerate client/pnpm-lock.yaml instead of merging it.",
};
