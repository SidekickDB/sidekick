export default {
  title:
    "Starters bundled with create-sidekick-app",
  resolve:
    "Keep `bundled: true` on every offered base in create-instant-app/src/projectBase.ts, also on a base upstream " +
    "adds, and keep SidekickDB/sidekick as the repository in scaffold.ts. Keep examples/bun-react on " +
    "`latest` and without bun.lock; if upstream changes that lockfile, delete it again. Keep vercel-ai-sdk in " +
    "unavailableProjectBases (its preview builds new PlatformApi({}) without apiURI, which throws " +
    "MissingApiURIError on SidekickDB; it needs a model key) and the " +
    "User-Agent edit in examples/ai-chat/src/lib/mockModel.ts.",
};
