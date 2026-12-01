export default {
  title:
    "Starters bundled with create-sidekick-app",
  resolve:
    "Keep `bundled: true` on every offered base in create-instant-app/src/projectBase.ts, also on a base upstream " +
    "adds, and keep SidekickDB/sidekick as the repository in scaffold.ts. Keep examples/bun-react on " +
    "`latest` and without bun.lock; if upstream changes that lockfile, delete it again. Keep vercel-ai-sdk offered and " +
    "bundled, the .env handling in backendConfig.ts and env.ts for a starter that reads apiURI from process.env, " +
    "the next steps index.ts prints for it, the packageManager handling in index.ts and packageManagerField.ts " +
    "(no starter pnpm value in a new project; removed for bun), its preview's single refresh per chat and error message " +
    "(refreshPreviewApp.ts, refresh-app/route.ts, preview/[subdomain]/page.tsx), and the User-Agent edit in " +
    "examples/ai-chat/src/lib/mockModel.ts. Keep SidekickDB's pinned versions in the starters (typescript, ai and " +
    "@ai-sdk/*, @types/node, prettier) unless upstream's are newer and compatible, the quote style and named " +
    "export that backendConfig.ts writes, and the lint, type and Prettier fixes in ai-chat and vercel-ai-sdk. " +
    "Keep SidekickDB's vite, @vitejs/plugin-react and @tanstack/devtools-vite ranges in the TanStack starters " +
    "unless upstream's are newer, and their exact nitro version instead of upstream's nitro-nightly.",
};
