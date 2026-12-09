export default {
  title:
    "SidekickDB release pipeline",
  resolve:
    "Upstream has none of these files except client/packages/mcp/package.json and " +
    "client/packages/create-sidekick-app/package.json: keep \"private\": true in the first and " +
    "\"license\": \"Apache-2.0\" in the second, and take upstream's other changes (server/flags-config is deleted, see removed-hosting). Keep the release workflows' shape (check.mjs enforces it). " +
    "Keep SidekickDB's version in version.ts, not upstream's (and its SidekickDB: comment on how releases run). " +
    "check.mjs fails if upstream raised a server version minimum above it: raise version.ts above that minimum (RELEASING.md).",
};
