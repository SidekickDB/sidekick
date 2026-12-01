// Run with: node --test scripts/upstream/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  allowlistByPath,
  lineIsProtected,
  SDK_IDENTIFIERS,
  DOCS_HOST_PENDING,
  isExcluded,
  isMoveTarget,
  isUntouched,
  movedFrom,
  normalizeText,
  PATH_RENAMES,
  renamePath,
  scanLeftovers,
} from "./rename.mjs";

function norm(file, text) {
  const once = normalizeText(file, text).text;
  // Every rewrite must be a fixed point.
  assert.equal(
    normalizeText(file, once).changes.length,
    0,
    `not idempotent:\n${once}`,
  );
  return once;
}

test("scoped packages are renamed, vendored and unknown ones are not", () => {
  assert.equal(
    norm(
      "client/packages/x/src/a.ts",
      "import { init } from '@instantdb/react-native';\n",
    ),
    "import { init } from '@sidekickdb/react-native';\n",
  );
  assert.equal(
    norm(
      "client/packages/x/src/a.ts",
      "import '@instantdb/react/nextjs'; import '@instantdb/eventsource';\n",
    ),
    "import '@sidekickdb/react/nextjs'; import '@instantdb/eventsource';\n",
  );
  // admin has its own copy of eventsource, so the old import is reported.
  const es = scanLeftovers(
    "client/packages/admin/src/subscribe.ts",
    "import { EventSource } from '@instantdb/eventsource';\n",
  );
  assert.deepEqual(
    es.map((l) => l.id),
    ["vendored-package"],
  );
  assert.match(es[0].hint, /client\/packages\/admin\/src\/eventsource\//);
  assert.equal(
    norm("client/a.md", "see @instantdb/newthing\n"),
    "see @instantdb/newthing\n",
  );
  const left = scanLeftovers("client/a.md", "see @instantdb/newthing\n");
  assert.equal(left[0].id, "unknown-scoped-package");
});

test("regex-escaped scoped names keep their escaping", () => {
  assert.equal(
    norm(
      "client/www/recipes.ts",
      "x.match(/from\\s+['\"]@instantdb\\/react['\"]/)\n",
    ),
    "x.match(/from\\s+['\"]@sidekickdb\\/react['\"]/)\n",
  );
});

test("emails and hosts are not package names", () => {
  const t = "email: 'stopa@instantdb.com', url: 'https://api.instantdb.com'\n";
  assert.equal(norm("client/www/a.ts", t), t);
});

test("CLI runner forms", () => {
  const cases = [
    ["npx instant-cli@latest push", "npx @sidekickdb/cli@latest push"],
    ["npx -y instant-cli init", "npx -y @sidekickdb/cli init"],
    [
      "pnpx instant-cli login",
      "pnpx --package=@sidekickdb/cli sidekick-cli login",
    ],
    [
      "pnpm dlx instant-cli@latest pull",
      "pnpm dlx --package=@sidekickdb/cli@latest sidekick-cli pull",
    ],
    [
      "bunx instant-cli push",
      "bunx --package=@sidekickdb/cli sidekick-cli push",
    ],
    ["pnpm exec instant-cli pull", "pnpm exec sidekick-cli pull"],
    ["which instant-cli", "which sidekick-cli"],
    ["npm i -g instant-cli", "npm i -g @sidekickdb/cli"],
    [
      "pnpm unlink --global instant-cli",
      "pnpm unlink --global @sidekickdb/cli",
    ],
    [
      "turbo run build --filter=instant-cli",
      "turbo run build --filter=@sidekickdb/cli",
    ],
    [
      "https://www.npmjs.com/package/instant-cli",
      "https://www.npmjs.com/package/@sidekickdb/cli",
    ],
  ];
  for (const [a, b] of cases)
    assert.equal(norm("client/www/app/docs/x/page.md", a + "\n"), b + "\n");
});

test("bare CLI subcommands: binary in CLI source, npx form in docs", () => {
  assert.equal(
    norm(
      "client/packages/cli/src/a.ts",
      "'hint: run `instant-cli auth client add --help`'\n",
    ),
    "'hint: run `sidekick-cli auth client add --help`'\n",
  );
  assert.equal(
    norm(
      "client/www/components/dash/Foo.tsx",
      'commandTemplate="instant-cli login"\n',
    ),
    'commandTemplate="npx @sidekickdb/cli login"\n',
  );
});

test("prose without a runner is left for a person and reported", () => {
  const t = "Use `instant-cli` to set up a new project.\n";
  assert.equal(norm("client/www/app/docs/a/page.md", t), t);
  assert.equal(
    scanLeftovers("client/www/app/docs/a/page.md", t)[0].id,
    "cli-name",
  );
});

test("module specifiers", () => {
  assert.equal(
    norm(
      "client/packages/create-sidekick-app/src/a.ts",
      "import { x } from 'instant-cli/ui';\nconst m = await import(\"instant-cli\");\n",
    ),
    "import { x } from '@sidekickdb/cli/ui';\nconst m = await import(\"@sidekickdb/cli\");\n",
  );
});

test("rewrites inside JS regex literals escape the new slash", () => {
  assert.equal(
    norm(
      "client/packages/create-sidekick-app/__tests__/e2e/a.test.ts",
      "expect(out).toMatch(/npx instant-cli push/);\n",
    ),
    "expect(out).toMatch(/npx @sidekickdb\\/cli push/);\n",
  );
});

test("wire identifiers are renamed wherever they appear", () => {
  const f = "client/packages/newpkg/src/a.ts";
  const t =
    [
      "  'X-Instant-Source': 'instant-cli',",
      "  'X-Instant-Source': 'create-instant-app',",
      "  'X-Instant-Version': version, 'X-Instant-Command': command,",
      "  headers['X-Instant-Metadata'] = m;",
      "  'Instant-Core-Version': v, 'Instant-Admin-Version': v, 'Instant-Platform-Version': v,",
      "  get('x-instant-server-hostname'), get('x-instant-server-port');",
      "  req.headers.get('instant-signature');",
      "const userAgent = `instant-cli/${version}`;",
      "new BroadcastChannel('@instantdb');",
      "    { ...(versions || {}), '@instantdb/core': coreVersion },",
    ].join("\n") + "\n";
  assert.equal(
    norm(f, t),
    [
      "  'X-Sidekick-Source': 'sidekick-cli',",
      "  'X-Sidekick-Source': 'create-sidekick-app',",
      "  'X-Sidekick-Version': version, 'X-Sidekick-Command': command,",
      "  headers['X-Sidekick-Metadata'] = m;",
      "  'Sidekick-Core-Version': v, 'Sidekick-Admin-Version': v, 'Sidekick-Platform-Version': v,",
      "  get('x-sidekick-server-hostname'), get('x-sidekick-server-port');",
      "  req.headers.get('sidekick-signature');",
      "const userAgent = `sidekick-cli/${version}`;",
      "new BroadcastChannel('@sidekickdb');",
      "    { ...(versions || {}), '@sidekickdb/core': coreVersion },",
    ].join("\n") + "\n",
  );
  assert.deepEqual(scanLeftovers(f, norm(f, t)), []);
});

test("wire headers: letter case is kept, unknown names are reported", () => {
  const f = "client/packages/x/src/a.ts";
  assert.equal(
    norm(f, "X-INSTANT-SOURCE x-instant-source Instant-Signature\n"),
    "X-SIDEKICK-SOURCE x-sidekick-source Sidekick-Signature\n",
  );
  // Not a header SidekickDB renamed: left alone and reported.
  const t = "h('X-Instant-Region', r); h('Instant-Foo-Version', v);\n";
  assert.equal(norm(f, t), t);
  assert.deepEqual(
    scanLeftovers(f, t).map((l) => [l.id, l.text]),
    [
      ["wire-header", t.trim()],
      ["wire-header", t.trim()],
    ],
  );
  // Longer names are not headers.
  for (const u of [
    "my-instant-signature",
    "x-instant-sourcemap",
    "instant-signatures",
  ])
    assert.equal(norm(f, `${u}\n`), `${u}\n`);
});

test("wire headers: the article before Sidekick-Signature", () => {
  assert.equal(
    norm(
      "client/www/app/docs/webhooks/page.md",
      "Each request carries an `Instant-Signature` header. An Instant-Signature header.\n",
    ),
    "Each request carries a `Sidekick-Signature` header. A Sidekick-Signature header.\n",
  );
});

test("wire headers: the article before every Instant-* header", () => {
  const f = "client/www/app/docs/a/page.md";
  assert.equal(
    norm(
      f,
      "an Instant-Core-Version header, an `instant-admin-version`, An Instant-Platform-Version, an instant-cli-version\n",
    ),
    "a Sidekick-Core-Version header, a `sidekick-admin-version`, A Sidekick-Platform-Version, a sidekick-cli-version\n",
  );
  // X-... starts with a vowel sound either way, and other words keep "an".
  const t = "an X-Instant-Source header, an Instant app\n";
  assert.equal(norm(f, t), "an X-Sidekick-Source header, an Instant app\n");
});

test("server User-Agents, the signature error and the source docstring", () => {
  assert.equal(
    norm(
      "server/src/instant/webhook_sender.clj",
      '(header "User-Agent" "InstantDB Webhook Sender")\n',
    ),
    '(header "User-Agent" "SidekickDB Webhook Sender")\n',
  );
  assert.equal(
    norm(
      "server/src/instant/auth/oauth.clj",
      '"User-Agent" "InstantDB OAuth"}\n',
    ),
    '"User-Agent" "SidekickDB OAuth"}\n',
  );
  assert.equal(
    norm(
      "client/packages/webhooks/src/index.ts",
      "throw new InstantError('Instant Signature did not validate', {\n",
    ),
    "throw new SidekickError('Sidekick Signature did not validate', {\n",
  );
  const doc =
    '   e.g: instant-cli, create-instant-app, platform-sdk, dashboard, etc."\n';
  // Upstream's path and SidekickDB's after the move (PATH_RENAMES).
  for (const f of [
    "server/src/instant/util/posthog.clj",
    "server/src/sidekick/util/posthog.clj",
  ])
    assert.equal(
      norm(f, doc),
      '   e.g: sidekick-cli, create-sidekick-app, platform-sdk, dashboard, etc."\n',
      f,
    );
  // The docstring rule is for that file only; prose elsewhere in server/
  // is not the wire rules' business.
  assert.equal(norm("server/src/instant/other.clj", doc), doc);
  assert.equal(norm("server/src/sidekick/other.clj", doc), doc);
});

test("recorded benchmark results are never touched", () => {
  for (const f of [
    "scripts/bench/self-hosted/results/2026-11-24-eb6dd470.md",
    "scripts/bench/self-hosted/results/2026-11-24-eb6dd470.json",
  ]) {
    assert.ok(isExcluded(f), f);
    assert.ok(isUntouched(f), f);
    const t =
      "headers: `X-Instant-Server-Hostname` packages/create-instant-app @instantdb/react INSTANT_APP_ID\n";
    assert.equal(normalizeText(f, t).text, t, f);
    assert.deepEqual(scanLeftovers(f, t), [], f);
  }
  // The harness next to them is renamed as usual.
  assert.equal(
    norm(
      "scripts/bench/self-hosted/smoke.mjs",
      "res.headers.get('x-instant-server-hostname');\n",
    ),
    "res.headers.get('x-sidekick-server-hostname');\n",
  );
});

test("wire identifiers are renamed in server/, where only the excluded-path rules run", () => {
  const clj =
    [
      '(def core-version-key (keyword "@instantdb/core"))',
      '    (assoc "@instantdb/react-native" (get versions k))',
      '  (get headers "instant-cli-version") (get headers "x-instant-source")',
      '  {"X-Instant-Server-Hostname" h "Access-Control-Expose-Headers" "X-Instant-Server-Hostname, X-Instant-Server-Port"}',
      '  (header "Instant-Signature" sig)',
      "  ;; e.g: instant-cli, create-instant-app, @instantdb/newpkg",
      '  (keyword "@instantdb/eventsource")',
    ].join("\n") + "\n";
  assert.equal(
    norm("server/src/instant/a.clj", clj),
    [
      '(def core-version-key (keyword "@sidekickdb/core"))',
      '    (assoc "@sidekickdb/react-native" (get versions k))',
      '  (get headers "sidekick-cli-version") (get headers "x-sidekick-source")',
      '  {"X-Sidekick-Server-Hostname" h "Access-Control-Expose-Headers" "X-Sidekick-Server-Hostname, X-Sidekick-Server-Port"}',
      '  (header "Sidekick-Signature" sig)',
      // Only the env, wire, namespace and path rules run in server/.
      "  ;; e.g: instant-cli, create-instant-app, @instantdb/newpkg",
      '  (keyword "@instantdb/eventsource")',
    ].join("\n") + "\n",
  );
  assert.equal(
    norm("server/test/instant/a_test.clj", '(get h "Instant-Signature")\n'),
    '(get h "Sidekick-Signature")\n',
  );
  // Session keys only in Clojure source and tests.
  for (const f of [
    "server/flags-config/instant.schema.ts",
    "server/flags-config/package.json",
  ]) {
    const t = 'import { i } from "@instantdb/core";\n';
    assert.equal(norm(f, t), t, f);
  }
  // Applied migrations and the other excluded directories keep everything.
  for (const f of [
    "server/resources/migrations/1_a.up.sql",
    "self-hosting/README.md",
    ".github/workflows/a.yml",
  ]) {
    const t = "X-Instant-Source Instant-Signature\n";
    assert.equal(normalizeText(f, t).text, t, f);
  }
});

test("create-instant-app: renamed, also as a path or route", () => {
  const t =
    [
      "npx create-instant-app@latest my-app",
      "cd client/packages/create-instant-app && pnpm dev",
      "[docs](/docs/create-instant-app)",
      "see create-instant-app/template/rules/AGENTS.md",
      "const home = join(tmpdir(), 'create-instant-app-e2e-home');",
      "npm create instant-app",
    ].join("\n") + "\n";
  assert.equal(
    norm("client/www/app/docs/a/page.md", t),
    [
      "npx create-sidekick-app@latest my-app",
      "cd client/packages/create-sidekick-app && pnpm dev",
      "[docs](/docs/create-sidekick-app)",
      "see create-sidekick-app/template/rules/AGENTS.md",
      "const home = join(tmpdir(), 'create-sidekick-app-e2e-home');",
      "npm create sidekick-app",
    ].join("\n") + "\n",
  );
});

test("path rules: files under an old path move to the new one", () => {
  assert.equal(
    renamePath("client/packages/create-instant-app/src/index.ts"),
    "client/packages/create-sidekick-app/src/index.ts",
  );
  assert.equal(
    renamePath("client/www/app/docs/create-instant-app/page.md"),
    "client/www/app/docs/create-sidekick-app/page.md",
  );
  // A file rule comes before its directory's rule.
  assert.equal(
    renamePath(
      "client/packages/create-instant-app/__tests__/e2e/create-instant-app.e2e.test.ts",
    ),
    "client/packages/create-sidekick-app/__tests__/e2e/create-sidekick-app.e2e.test.ts",
  );
  // Only whole segments: a sibling that shares the prefix stays.
  for (const f of [
    "client/packages/create-instant-app-x/a.ts",
    "client/packages/create-sidekick-app/src/index.ts",
    "client/packages/cli/src/index.ts",
  ]) {
    assert.equal(renamePath(f), f);
    assert.equal(movedFrom(f), null, f);
  }
  assert.ok(movedFrom("client/packages/create-instant-app/package.json"));
  assert.ok(isMoveTarget("client/packages/create-sidekick-app/package.json"));
  assert.ok(!isMoveTarget("client/packages/cli/package.json"));
  // No rule moves a file to a place another rule moves away from.
  for (const r of PATH_RENAMES.filter((r) => !r.match))
    assert.equal(movedFrom(r.to), null, `${r.from} -> ${r.to}`);
});

test("path rules: the CLI's config files get sidekick.* names", () => {
  for (const [from, to] of [
    ["examples/vite-react/src/instant.schema.ts", "examples/vite-react/src/sidekick.schema.ts"],
    ["examples/expo/instant.perms.ts", "examples/expo/sidekick.perms.ts"],
    ["client/sandbox/strong-init-vite/instant.schema.v2.ts", "client/sandbox/strong-init-vite/sidekick.schema.v2.ts"],
    ["client/packages/mcp/src/db/instant.email.tsx", "client/packages/mcp/src/db/sidekick.email.tsx"],
    ["client/www/instant.config.json", "client/www/sidekick.config.json"],
    // After the prefix rule of the same path.
    [
      "client/packages/create-instant-app/template/instant.schema.ts",
      "client/packages/create-sidekick-app/template/sidekick.schema.ts",
    ],
  ]) {
    assert.equal(renamePath(from), to, from);
    assert.ok(movedFrom(from), from);
    assert.equal(movedFrom(to), null, to);
  }
  // A file rule does not make a directory a move target.
  assert.ok(!isMoveTarget("examples/vite-react/src/sidekick.schema.ts"));
  for (const f of [
    // The server's own files are not the CLI's.
    "server/flags-config/instant.schema.ts",
    "examples/a/src/instant.schema",
    "examples/a/src/my-instant.schema.ts",
    "examples/a/instant.schema/index.ts",
    "examples/a/src/instant.ts",
  ]) {
    assert.equal(renamePath(f), f, f);
    assert.equal(movedFrom(f), null, f);
  }
});

test("config files: references get the new names", () => {
  const cases = [
    ['import schema from "../instant.schema";', 'import schema from "../sidekick.schema";'],
    ["import type { AppSchema } from '@/instant.schema.ts';", "import type { AppSchema } from '@/sidekick.schema.ts';"],
    ["Edit `instant.perms.ts`, then push.", "Edit `sidekick.perms.ts`, then push."],
    ["  files: 'app/instant.email',", "  files: 'app/sidekick.email',"],
    ["path.join(dir, 'instant.config.ts')", "path.join(dir, 'sidekick.config.ts')"],
    ["findPathsRecursive('src', 3, 'instant.schema');", "findPathsRecursive('src', 3, 'sidekick.schema');"],
    // Not a config file name.
    ["my-instant.email instant.schemas window.instant.config", "my-instant.email instant.schemas window.instant.config"],
    ["const x = instant.config;", "const x = instant.config;"],
    ["// matches: src/lib/instant.schema", "// matches: src/lib/sidekick.schema"],
    // A link that repo-link moves to SidekickDB's repository.
    [
      "https://github.com/instantdb/instant/blob/main/examples/x/instant.schema.ts",
      "https://github.com/SidekickDB/sidekick/blob/main/examples/x/sidekick.schema.ts",
    ],
  ];
  for (const [from, to] of cases)
    assert.equal(norm("examples/a/src/db.ts", `${from}\n`), `${to}\n`, from);
  // A link left on Instant's repository names Instant's file.
  const link =
    "https://github.com/instantdb/instant/blob/main/examples/x/instant.schema.ts\n";
  assert.equal(norm("client/packages/core/src/a.ts", link), link);
  // Not in excluded paths other than by their own rules.
  const wf = "run: cat src/instant.schema.ts\n";
  assert.equal(normalizeText(".github/workflows/x.yml", wf).text, wf);
});

test("backups: the default file name is sidekick-backup-*", () => {
  for (const [from, to] of [
    ["  return `instant-backup-${safe}.zip`;", "  return `sidekick-backup-${safe}.zip`;"],
    ["'Defaults to instant-backup-<timestamp>.zip',", "'Defaults to sidekick-backup-<timestamp>.zip',"],
    ["'instant-backup-2026-08-05T07-12-00-000Z.zip',", "'sidekick-backup-2026-08-05T07-12-00-000Z.zip',"],
  ])
    assert.equal(norm("client/packages/platform/src/backups.ts", `${from}\n`), `${to}\n`);
  // Not the self-hosting stack's names, and not a longer name.
  for (const [f, t] of [
    ["self-hosting/backup.sh", "PREFIX=instant-backup-$(date)\n"],
    ["client/www/a.md", "my-instant-backup-1.zip instant-backups\n"],
  ])
    assert.equal(normalizeText(f, t).text, t, f);
});

test("platform: the OAuth popup window is sidekick_oauth_*", () => {
  const from = "    `instantdb_oauth_${Math.random()}`.replace('.', ''),\n";
  assert.equal(
    norm("client/packages/platform/src/oauth.ts", from),
    "    `sidekick_oauth_${Math.random()}`.replace('.', ''),\n",
  );
  // Only in the packages, and only as a string's start.
  assert.equal(norm("client/www/a.ts", from), from);
  const word = "const x = my_instantdb_oauth_y;\n";
  assert.equal(norm("client/packages/platform/src/a.ts", word), word);
});

test("client packages: the product's name in prose, samples and test data", () => {
  const f = "client/packages/webhooks/src/index.ts";
  for (const [from, to] of [
    ["   * Listen for connection status changes to Instant. This is useful", "   * Listen for connection status changes to SidekickDB. This is useful"],
    ["  /** Where Instant POSTs event payloads to. */", "  /** Where the server POSTs event payloads to. */"],
    ["   * Instant disables the webhook (e.g. after", "   * the server disables the webhook (e.g. after"],
    ["// Updates instantly", "// Updates in real time"],
    ["<!-- * Updates instantly -->", "<!-- * Updates in real time -->"],
    ["    <title>Instant React UMD standalone example/test</title>", "    <title>SidekickDB React UMD standalone example/test</title>"],
    ["  // https://github.com/instantdb/instant/pull/505", "  // upstream pull request #505"],
    ["  appId: 'my-instant-app-id',", "  appId: 'my-sidekick-app-id',"],
    ["npx create-expo-app instant-rn-demo", "npx create-expo-app sidekick-rn-demo"],
    ["  redirectUri: 'https://example.com/oauth/instant/redirect',", "  redirectUri: 'https://example.com/oauth/sidekick/redirect',"],
    ["router.post('/webhooks/instant', async (ctx) => {", "router.post('/webhooks/sidekick', async (ctx) => {"],
    ["  @Post('instant')", "  @Post('sidekick')"],
    ["  url: 'https://example.com/instant',", "  url: 'https://example.com/sidekick',"],
    ['      "@instant/react": "/dist/standalone/index.mjs",', '      "@sidekickdb/react": "/dist/standalone/index.mjs",'],
    ["  const u = 'https://api.instant.example/x';", "  const u = 'https://api.sidekick.example/x';"],
    ["  ['wss://instant.example', 'instant.example'],", "  ['wss://sidekick.example', 'sidekick.example'],"],
    ["  element.className = 'instant-devtool-toggler';", "  element.className = 'sidekick-devtool-toggler';"],
    ["  const { config: configDir } = envPaths('instantdb-prod');", "  const { config: configDir } = envPaths('sidekick');"],
  ])
    assert.equal(norm(f, `${from}\n`), `${to}\n`, from);
  // The private link is dropped, the comment around it stays.
  assert.equal(
    norm(
      "client/packages/core/src/store.ts",
      "    // possible to enter a state.\n    // See: https://github.com/jsventures/instant-local/pull/132 for details.\n    // For now, we no-op.\n",
    ),
    "    // possible to enter a state.\n    // For now, we no-op.\n",
  );
  // Only in the client packages, and only the phrases and names listed:
  // other sentences are left (and caught by the old-name check).
  for (const [file, t] of [
    ["client/www/a.ts", "// Listen for connection status changes to Instant.\n"],
    ["examples/a/README.md", "appId: 'my-instant-app-id',\n"],
    [f, "// Instant does something new.\n"],
    [f, "const x = instantly(1);\n"],
    [f, "url: 'https://example.com/instant/other',\n"],
  ])
    assert.equal(norm(file, t), t, t);
});

test("client packages: names one file holds", () => {
  for (const [f, from, to] of [
    ["client/packages/cli/__tests__/authOriginManagement.test.ts", "  ['project', 'instant-preview'],", "  ['project', 'sidekick-preview'],"],
    ["client/packages/cli/__tests__/authOriginManagement.test.ts", "  ['scheme', 'instant://'],", "  ['scheme', 'sidekick://'],"],
    ["client/packages/cli/__tests__/authOriginManagement.test.ts", "      { service: 'custom-scheme', params: ['instant'] },", "      { service: 'custom-scheme', params: ['sidekick'] },"],
    ["client/packages/cli/__tests__/authOriginManagement.test.ts", "    expect(s).toContain('Origin added: instant://');", "    expect(s).toContain('Origin added: sidekick://');"],
    ["client/packages/mcp/package.json", '    "instant-mcp": "./dist/index.js"', '    "sidekick-mcp": "./dist/index.js"'],
    ["client/packages/core/src/utils/dates.ts", "function zenecaDateStrToInstant(s) {", "function zenecaDateStrToDate(s) {"],
    ["client/packages/core/src/utils/dates.ts", "    const instant = tryParseDateString(parser, s);", "    const date = tryParseDateString(parser, s);"],
    ["client/packages/core/src/utils/dates.ts", "      dateStrToInstant(x) || jsonStrToInstant(x);", "      dateStrToDate(x) || jsonStrToDate(x);"],
    ["client/www/components/product/database/ArchDiagramAnimated.tsx", "type Phase = 'converge' | 'instant' | 'instant-lines';", "type Phase = 'converge' | 'sidekick' | 'sidekick-lines';"],
    ["client/www/components/product/database/ArchDiagramAnimated.tsx", "  const showInstant = phase === 'instant';", "  const showSidekick = phase === 'sidekick';"],
    ["client/www/components/product/database/ArchDiagramAnimated.tsx", "  key={`instant-line-${i}`}", "  key={`sidekick-line-${i}`}"],
  ])
    assert.equal(norm(f, `${from}\n`), `${to}\n`, from);
  // The same text elsewhere is not these files' names.
  for (const [f, t] of [
    ["client/packages/cli/src/a.ts", "  ['project', 'instant-preview'],\n"],
    ["client/packages/core/src/a.ts", "    const instant = parse(s);\n"],
    ["client/packages/admin/package.json", '    "instant-mcp": "./dist/index.js"\n'],
    ["client/www/components/a.tsx", "  const showInstant = phase === 'instant';\n"],
  ])
    assert.equal(norm(f, t), t, t);
});

test("brand text: upstream's tagline and people", () => {
  for (const [f, from, to] of [
    ["client/www/lib/intern/sidekick-rules.md", "Instant is a client-side database (Modern Firebase) with built-in queries, transactions, auth, permissions, storage, real-time, and offline support.", "Instant is a client-side database with built-in queries, transactions, auth, permissions, storage, real-time, and offline support."],
    ["client/dev-llm-rules.md", "SidekickDB is a client-side database (Modern Firebase) with built-in queries,", "SidekickDB is a client-side database with built-in queries,"],
    ["client/packages/core/src/Reactor.js", "      message: msg.message || 'Uh-oh, something went wrong. Ping Joe & Stopa.',", "      message: msg.message || 'Uh-oh, something went wrong. Please try again.',"],
    ["client/packages/core/src/SyncTable.ts", "      message: msg.message || 'Uh-oh, something went wrong. Ping Joe & Stopa.',", "      message: msg.message || 'Uh-oh, something went wrong. Please try again.',"],
    ["client/www/app/docs/users/page.md", "  extraFields: { nickname: 'nezaj' },", "  extraFields: { nickname: 'ava' },"],
    ["client/www/app/docs/auth/magic-codes/[[...tab]]/page.md", "  extraFields: { nickname: 'nezaj' },", "  extraFields: { nickname: 'ava' },"],
    ["client/www/components/product/database/CLIPushCard.tsx", "  { text: 'nezaj', color: green },", "  { text: 'ava', color: green },"],
    // Upstream's address, after fixture-email.
    ["client/packages/admin/src/index.ts", '   *  await db.asUser({email: "stopa@instantdb.com"}).query({ goals: {} })', '   *  await db.asUser({email: "ava@example.com"}).query({ goals: {} })'],
  ])
    assert.equal(norm(f, `${from}\n`), `${to}\n`, from);
  // Only the phrases and files listed: the handles in test data, posts'
  // authors, links and other words stay.
  for (const [f, t] of [
    ["server/dev-llm-rules.md", "Instant is a client-side database (Modern Firebase) with built-in queries,\n"],
    ["client/www/app/docs/page.md", "    title: Instant - The Modern Firebase.\n"],
    ["client/www/lib/posts.ts", "  nezaj: {\n"],
    ["client/www/_posts/conj.md", "authors: nezaj\n"],
    ["client/www/components/a.tsx", "  { text: 'nezaj', color: green },\n"],
    ["client/www/app/docs/a/page.md", "  extraFields: { nickname: 'nezajx' },\n"],
    ["client/www/app/docs/a/page.md", "[nezaj](https://github.com/nezaj)\n"],
    ["client/www/components/a.tsx", "      message: msg.message || 'Uh-oh, something went wrong. Ping Joe & Stopa.',\n"],
    ["client/packages/core/__tests__/src/a.test.ts", "    sidetx.lookup('email', 'stopa@example.com')\n"],
    ["client/packages/admin/src/index.ts", "    email: 'stopa@example.com',\n"],
  ])
    assert.equal(norm(f, t), t, t);
});

test("test data: addresses at Instant's domain use example.com", () => {
  assert.equal(
    norm(
      "client/packages/core/__tests__/src/a.test.ts",
      "lookup('email', 'stopa@instantdb.com'), 'a.b+c@instantdb.com'\n",
    ),
    "lookup('email', 'stopa@example.com'), 'a.b+c@example.com'\n",
  );
  // Only in the packages; hosts are not addresses.
  const t = "'stopa@instantdb.com' https://api.instantdb.com\n";
  assert.equal(norm("client/www/a.ts", t), t);
  assert.equal(
    norm("client/packages/core/src/a.ts", "https://api.instantdb.com\n"),
    "https://api.instantdb.com\n",
  );
});

test("path rules: references are rewritten, also in excluded paths", () => {
  const t =
    [
      "working-directory: client/packages/create-instant-app",
      "cd ./packages/create-instant-app/template && ls",
      "homepage: https://sidekickdb.co/docs/create-instant-app#flags",
      "client/packages/create-instant-app-x stays",
    ].join("\n") + "\n";
  const want =
    [
      "working-directory: client/packages/create-sidekick-app",
      "cd ./packages/create-sidekick-app/template && ls",
      "homepage: https://sidekickdb.co/docs/create-sidekick-app#flags",
      "client/packages/create-instant-app-x stays",
    ].join("\n") + "\n";
  for (const f of [".github/workflows/x.yml", "server/README.md"]) {
    assert.ok(isExcluded(f) && !isUntouched(f), f);
    assert.equal(norm(f, t), want, f);
    // Only path references: other old names stay in excluded paths.
    const other = "npx instant-cli push @instantdb/react\n";
    assert.equal(normalizeText(f, other).text, other, f);
  }
  // Untouched files keep the old paths.
  for (const f of [
    "UPSTREAM.md",
    "scripts/upstream/rename.mjs",
    "client/pnpm-lock.yaml",
    "scripts/brand/old-name-allowlist.txt",
  ]) {
    assert.ok(isUntouched(f), f);
    assert.equal(normalizeText(f, t).text, t, f);
  }
});

test("path rules: links to Instant's site and repository keep the old path", () => {
  const links = [
    "[x](https://www.instantdb.com/docs/create-instant-app)",
    "see https://instantdb.com/docs/create-instant-app#flags",
    "https://github.com/instantdb/instant/tree/main/client/packages/create-instant-app/src",
    "https://github.com/instantdb/instant/blob/v1.0.0/client/packages/create-instant-app/README.md",
  ];
  for (const f of [
    "client/packages/react/README.md",
    ".github/workflows/x.yml",
  ]) {
    for (const l of links)
      assert.equal(norm(f, `${l}\n`), `${l}\n`, `${f}: ${l}`);
  }
  // Reported, since the link names Instant's copy.
  const left = scanLeftovers(
    "client/packages/react/README.md",
    `${links[0]}\n`,
  );
  assert.deepEqual(
    left.map((l) => l.id),
    ["create-app-name"],
  );
  assert.match(left[0].hint, /link to Instant's site or repository/);
  // SidekickDB's own repository, npm and relative links get the new path;
  // a link and a plain path on one line are told apart.
  const t =
    [
      "https://github.com/SidekickDB/sidekick/tree/main/client/packages/create-instant-app",
      "https://www.npmjs.com/package/create-instant-app",
      "https://www.instantdb.com/docs (then cd packages/create-instant-app)",
    ].join("\n") + "\n";
  assert.equal(
    norm("client/packages/react/README.md", t),
    [
      "https://github.com/SidekickDB/sidekick/tree/main/client/packages/create-sidekick-app",
      "https://www.npmjs.com/package/create-sidekick-app",
      "https://www.instantdb.com/docs (then cd packages/create-sidekick-app)",
    ].join("\n") + "\n",
  );
});

test("path rules: a package.json link moved to SidekickDB's repository gets the new path", () => {
  // Upstream's create-instant-app package.json, as it is.
  const f = "client/packages/create-sidekick-app/package.json";
  const t =
    '{\n  "homepage": "https://github.com/instantdb/instant/tree/main/client/packages/create-instant-app",\n  "repository": {\n    "directory": "client/packages/create-instant-app"\n  }\n}\n';
  const out = norm(f, t);
  assert.equal(
    out,
    '{\n  "homepage": "https://github.com/SidekickDB/sidekick/tree/main/client/packages/create-sidekick-app",\n  "repository": {\n    "directory": "client/packages/create-sidekick-app"\n  }\n}\n',
  );
  assert.deepEqual(
    scanLeftovers(f, out).filter((l) => l.id !== "package-bugs-field"),
    [],
  );
});

test("path rules: a comma ends a link", () => {
  const f = "client/packages/react/README.md";
  assert.equal(
    norm(
      f,
      "https://github.com/instantdb/instant/tree/main/client/packages/create-instant-app,packages/create-instant-app\n",
    ),
    "https://github.com/instantdb/instant/tree/main/client/packages/create-instant-app,packages/create-sidekick-app\n",
  );
});

test("path rules: a docs link moved by docs-host gets the new route in one pass", () => {
  const f = "client/www/app/docs/a/page.md";
  const once = normalizeText(
    f,
    "[x](https://www.instantdb.com/docs/create-instant-app#flags)\n",
  );
  assert.equal(
    once.text,
    "[x](https://sidekickdb.co/docs/create-sidekick-app#flags)\n",
  );
  assert.equal(normalizeText(f, once.text).changes.length, 0);
  assert.deepEqual(scanLeftovers(f, once.text), []);
});

test("path rules: refsIn keeps a route rename inside its app", () => {
  assert.equal(
    renamePath("client/sandbox/react-nextjs/app/api/instant/route.ts"),
    "client/sandbox/react-nextjs/app/api/sidekick/route.ts",
  );
  assert.equal(
    renamePath(
      "client/sandbox/react-nextjs/app/api/chat-instant-stream/route.ts",
    ),
    "client/sandbox/react-nextjs/app/api/chat-sidekick-stream/route.ts",
  );
  const t =
    "  firstPartyPath: '/api/instant',\n  api: '/api/chat-instant-stream',\n  api: '/api/chat-instant',\n";
  assert.equal(
    norm("client/sandbox/react-nextjs/app/play/ssr/db.ts", t),
    "  firstPartyPath: '/api/sidekick',\n  api: '/api/chat-sidekick-stream',\n  api: '/api/chat-sidekick',\n",
  );
  // The examples and the docs move the route handler too ("starter-route");
  // the chat routes are the sandbox's own.
  for (const f of [
    "examples/ai-chat/src/lib/db.ts",
    "client/www/app/docs/next-ssr/page.md",
  ]) {
    assert.equal(
      norm(f, "  firstPartyPath: '/api/instant',\n"),
      "  firstPartyPath: '/api/sidekick',\n",
      f,
    );
    assert.equal(
      norm(f, "  api: '/api/chat-instant',\n"),
      "  api: '/api/chat-instant',\n",
      f,
    );
  }
});

test("path rules: the agent rules file and its sandbox copy", () => {
  assert.equal(
    norm(
      "client/www/scripts/gen-llm-rules.ts",
      "const TEMPLATE_PATH = path.join(__dirname, '../lib/intern/instant-rules.md');\n",
    ),
    "const TEMPLATE_PATH = path.join(__dirname, '../lib/intern/sidekick-rules.md');\n",
  );
  // A longer name that ends the same is not the file.
  const t = "see figma-make-instant-rules.md\n";
  assert.equal(norm("client/www/a.md", t), t);
});

test("the client workspace's own package names", () => {
  assert.equal(
    norm("client/www/package.json", '{\n  "name": "instant-www",\n}\n'),
    '{\n  "name": "sidekick-www",\n}\n',
  );
  assert.equal(
    norm("client/package.json", '{\n  "name": "instant-local-monorepo",\n}\n'),
    '{\n  "name": "sidekick-monorepo",\n}\n',
  );
  assert.equal(
    norm(
      "client/Dockerfile.www",
      "RUN pnpm turbo prune instant-www --docker\n",
    ),
    "RUN pnpm turbo prune sidekick-www --docker\n",
  );
  // Not part of a longer name or a path.
  for (const t of ["my-instant-www\n", "assets/instant-www.png\n"])
    assert.equal(norm("client/www/a.md", t), t);
});

test("package.json: names, binary, deps, scripts, metadata", () => {
  const pkg = `{
  "name": "instant-cli",
  "homepage": "https://github.com/instantdb/instant/tree/main/client/packages/cli",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/instantdb/instant.git",
    "directory": "client/packages/cli"
  },
  "bugs": {
    "url": "https://github.com/SidekickDB/sidekick/issues"
  },
  "bin": {
    "instant-cli": "bin/index.js"
  },
  "files": ["dist"],
  "scripts": {
    "instant-cli-init": "FOO=1 instant-cli init --app x",
    "build": "tsc"
  },
  "dependencies": {
    "@instantdb/core": "workspace:*",
    "@instantdb/eventsource": "4.1.0-2"
  },
  "devDependencies": {
    "instant-cli": "^0.19.20"
  }
}
`;
  const out = norm("client/packages/cli/package.json", pkg);
  assert.match(out, /"name": "@sidekickdb\/cli"/);
  assert.match(
    out,
    /"homepage": "https:\/\/github.com\/SidekickDB\/sidekick\/tree\/main\/client\/packages\/cli"/,
  );
  assert.match(
    out,
    /"url": "git\+https:\/\/github.com\/SidekickDB\/sidekick.git"/,
  );
  assert.match(out, /"bin": \{\n    "sidekick-cli": "bin\/index.js"\n  \}/);
  assert.match(out, /"sidekick-cli-init": "FOO=1 sidekick-cli init --app x"/);
  assert.match(out, /"@sidekickdb\/core": "workspace:\*"/);
  assert.match(out, /"@instantdb\/eventsource": "4.1.0-2"/);
  // A renamed package is only resolvable from the workspace.
  assert.match(out, /"@sidekickdb\/cli": "workspace:\*"/);
  // The eventsource dependency is not renamed but reported: admin has its
  // own copy.
  assert.deepEqual(
    scanLeftovers("client/packages/cli/package.json", out).map((l) => l.id),
    ["vendored-package"],
  );
});

test("examples keep registry specs (they are outside the workspace)", () => {
  const pkg =
    '{\n  "dependencies": {\n    "@instantdb/react": "latest"\n  }\n}\n';
  assert.equal(
    norm("examples/foo/package.json", pkg),
    '{\n  "dependencies": {\n    "@sidekickdb/react": "latest"\n  }\n}\n',
  );
});

test("environment variables: INSTANT_* and prefixed forms, also in excluded paths", () => {
  const t =
    [
      "INSTANT_APP_ID=abc",
      "const id = process.env.NEXT_PUBLIC_INSTANT_APP_ID ?? process.env.VITE_INSTANT_APP_ID;",
      "  INSTANT_BACKEND_URL: ${SERVER_URL:? example}",
      '(System/getenv "INSTANT_CONFIG_S3_ENDPOINT")',
      "`${name}=${appId}\\nINSTANT_APP_ADMIN_TOKEN=${token}`",
      "Every INSTANT_* variable; '__INSTANT_APP_ID__'",
      "INSTANT_ON_INSTANT_APP_ID",
      "MYINSTANT_X, instant_x and Instant_X stay",
    ].join("\n") + "\n";
  const want =
    [
      "SIDEKICK_APP_ID=abc",
      "const id = process.env.NEXT_PUBLIC_SIDEKICK_APP_ID ?? process.env.VITE_SIDEKICK_APP_ID;",
      "  SIDEKICK_BACKEND_URL: ${SERVER_URL:? example}",
      '(System/getenv "SIDEKICK_CONFIG_S3_ENDPOINT")',
      "`${name}=${appId}\\nSIDEKICK_APP_ADMIN_TOKEN=${token}`",
      "Every SIDEKICK_* variable; '__SIDEKICK_APP_ID__'",
      "SIDEKICK_ON_SIDEKICK_APP_ID",
      "MYINSTANT_X, instant_x and Instant_X stay",
    ].join("\n") + "\n";
  for (const f of [
    "client/packages/cli/src/a.ts",
    "examples/vite-react/.env.example",
    "server/src/instant/config.clj",
    "self-hosting/docker-compose.yml",
    ".github/workflows/x.yml",
    // DOCS_HOST_PENDING holds back the link rules there, not this one.
    "client/www/recipes.ts",
    "client/www/app/getadb/meta/generateMarkdown.ts",
  ]) {
    assert.equal(norm(f, t), want, f);
  }
  for (const f of [
    "server/resources/migrations/1_up.sql",
    "server/resources/migrations/42_add_app_config.down.sql",
    "UPSTREAM.md",
    "scripts/upstream/rename.mjs",
    "scripts/brand/old-name-allowlist.txt",
  ]) {
    assert.equal(normalizeText(f, t).text, t, f);
  }
  assert.ok(scanLeftovers("client/packages/cli/src/a.ts", want).length === 0);
});

test("excluded paths are never touched", () => {
  for (const f of [
    "server/deps.edn",
    "self-hosting/README.md",
    ".github/workflows/js.yml",
    "client/pnpm-lock.yaml",
    "examples/a/bun.lock",
    "LICENSE.md",
    "UPSTREAM.md",
  ]) {
    assert.ok(isExcluded(f), f);
    const t = "npx instant-cli push @instantdb/react\n";
    assert.equal(normalizeText(f, t).text, t, f);
  }
});

test("the benchmark's check of the old docs route keeps the route", () => {
  const f = ".github/workflows/sidekick-self-hosted-bench.yml";
  const t = "            /docs/create-instant-app /essays \\\n";
  assert.equal(norm(f, t), t);
  // Elsewhere in the workflow the route is renamed.
  assert.equal(
    norm(f, "            /docs/create-instant-app \\\n"),
    "            /docs/create-sidekick-app \\\n",
  );
});

test("allowlisted lines keep old names", () => {
  const t = "rc bucket remove --force local/instant-bucket\n";
  assert.equal(norm("self-hosting/UPGRADE.md", t), t);
  assert.equal(
    norm("self-hosting/other.md", t),
    "rc bucket remove --force local/sidekick-bucket\n",
  );
});

test("the server's old package scope, for refusing clients from before 3.0, is kept", () => {
  const f = "server/src/sidekick/reactive/session.clj";
  const t = '(def old-package-scope "@instantdb/")\n';
  assert.ok(lineIsProtected(f, t.trimEnd()));
  assert.equal(norm(f, t), t);
  // The session's version keys next to it are renamed as usual.
  assert.equal(
    norm(f, '(def core-version-key (keyword "@instantdb/core"))\n'),
    '(def core-version-key (keyword "@sidekickdb/core"))\n',
  );
});

test("an allowlist entry under a moved path protects the file at the new path", () => {
  const m = allowlistByPath([
    ["client/packages/react/src/next-ssr/getUserFromInstantCookie.ts", /x/, "why"],
    ["client/packages/core/src/a.ts", /y/, "why"],
  ]);
  assert.deepEqual([...m.keys()], [
    "client/packages/react/src/next-ssr/getUserFromSidekickCookie.ts",
    "client/packages/core/src/a.ts",
  ]);
});

test("no legacy-project support is kept", () => {
  // Upstream's lines for the CLI's project detection are renamed like any
  // other.
  assert.equal(
    norm("client/packages/cli/src/context/projectInfo.ts", "    '@instantdb/react',\n"),
    "    '@sidekickdb/react',\n",
  );
  assert.ok(
    !isExcluded("client/packages/cli/__tests__/legacyPackageCompat.test.ts"),
  );
});

test("storage names: databases, keys, cookie, flags and globals", () => {
  const cases = [
    [
      "client/packages/core/src/IndexedDBStorage.ts",
      "    this.dbName = `instant_${appId}_${version}`;\n",
      "    this.dbName = `sidekick_${appId}_${version}`;\n",
    ],
    [
      "client/packages/core/src/IndexedDBStorage.ts",
      "  const v5db = await existingDb(`instant_${appId}_5`);\n",
      "  const v5db = await existingDb(`sidekick_${appId}_5`);\n",
    ],
    [
      "client/packages/react-native-mmkv/src/index.ts",
      "      id: `instant-${appId}-${storeName}`,\n",
      "      id: `sidekick-${appId}-${storeName}`,\n",
    ],
    [
      "client/packages/admin/src/index.ts",
      "    const cookieName = 'instant_user_' + this.config.appId;\n",
      "    const cookieName = 'sidekick_user_' + this.config.appId;\n",
    ],
    [
      "client/packages/core/src/utils/flags.ts",
      "  instantLogs = !!window.localStorage.getItem('__instantLogging');\n",
      "  sidekickLogs = !!window.localStorage.getItem('__sidekickLogging');\n",
    ],
    [
      "client/www/lib/config.ts",
      "    return window.__instantConfig?.apiURI;\n",
      "    return window.__sidekickConfig?.apiURI;\n",
    ],
    [
      "client/www/components/Dev.tsx",
      "          getLocal(`__instant__flag__${k}`) ?? false,\n",
      "          getLocal(`__sidekick__flag__${k}`) ?? false,\n",
    ],
    [
      "client/www/components/dash/explorer/QueryInspector.tsx",
      "const SAVED_QUERIES_CACHE_KEY = '__instant:explorer-saved-queries';\n",
      "const SAVED_QUERIES_CACHE_KEY = '__sidekick:explorer-saved-queries';\n",
    ],
  ];
  for (const [file, before, after] of cases)
    assert.equal(norm(file, before), after, file);
  // Not the SQL tables (the SQL rules' in server/) and not other words.
  for (const [file, t] of [
    ["client/www/a.ts", "const x = my_instant_${y};\n"],
    ["client/www/a.ts", "const x = instant_logs;\n"],
    ["client/www/a.ts", "select * from instant_user_refresh_tokens;\n"],
  ])
    assert.equal(norm(file, t), t, file);
});

test("storage names: the one-time migration lines keep the old names", () => {
  const lines = [
    [
      "client/packages/core/src/IndexedDBStorage.ts",
      "const oldDbName = (appId: string, v: number) => `instant_${appId}_${v}`;\n",
    ],
    [
      "client/packages/core/src/createRouteHandler.ts",
      "const oldCookieName = (appId: string) => `instant_user_${appId}`;\n",
    ],
    ["client/packages/core/src/utils/flags.ts", "    const oldKey = '__instantLogging';\n"],
    [
      "client/packages/react/src/next-ssr/getUserFromSidekickCookie.ts",
      "  const oldName = 'instant_user_' + appId;\n",
    ],
    [
      "client/packages/admin/src/index.ts",
      "    const oldCookieName = 'instant_user_' + this.config.appId;\n",
    ],
    [
      "client/packages/components/src/components/explorer/query-inspector.tsx",
      "    const oldKey = key.replace(/^__sidekick:/, '__instant:');\n",
    ],
    [
      "client/packages/react-native/src/Storage.native.ts",
      "    const old = new PrefixedKeys(`instant_${appId}_${version}_${dbName}_`);\n",
    ],
    [
      "client/packages/react-native-mmkv/src/index.ts",
      "    const oldId = `instant-${appId}-${storeName}`;\n",
    ],
    [
      "client/packages/expo-sqlite/src/index.ts",
      "    const oldStoreName = `instant-${appId}-${storeName}`;\n",
    ],
  ];
  for (const [file, t] of lines) {
    assert.equal(norm(file, t), t, file);
    // The same line elsewhere is renamed.
    assert.notEqual(norm("client/packages/other/src/a.ts", t), t, file);
  }
  // Upstream's own store name in the same file is not protected.
  assert.equal(
    norm(
      "client/packages/expo-sqlite/src/index.ts",
      "      `instant-${appId}-${storeName}`,\n",
    ),
    "      `sidekick-${appId}-${storeName}`,\n",
  );
});

test("CRLF line endings are preserved", () => {
  assert.equal(
    norm("client/a.md", "a @instantdb/core\r\nb\r\n"),
    "a @sidekickdb/core\r\nb\r\n",
  );
});

test("path forms: our packages renamed, vendored kept and reported, unknown reported", () => {
  const f = "client/packages/x/src/a.ts";
  assert.equal(
    norm(f, "COPY node_modules/@instantdb/react ./r\n"),
    "COPY node_modules/@sidekickdb/react ./r\n",
  );
  assert.equal(
    norm(
      f,
      "join(dir, 'node_modules', '@instantdb', 'react', 'package.json')\n",
    ),
    "join(dir, 'node_modules', '@sidekickdb', 'react', 'package.json')\n",
  );
  // eventsource paths are left alone and reported (admin has its own copy).
  for (const [t, id] of [
    [
      "alias: { es: 'node_modules/@instantdb/eventsource' }\n",
      "vendored-package",
    ],
    [
      "join(dir, 'node_modules', '@instantdb', 'eventsource')\n",
      "scope-path-segment",
    ],
  ]) {
    assert.equal(norm(f, t), t);
    const left = scanLeftovers(f, t);
    assert.deepEqual(
      left.map((l) => l.id),
      [id],
    );
    assert.match(left[0].hint, /own copy in client\/packages\/admin/);
  }
  const cases = [
    [
      "join(dir, 'node_modules', '@instantdb', 'newpkg')\n",
      "scope-path-segment",
    ],
    ["x node_modules/@instantdb/newpkg/index.js\n", "unknown-scoped-package"],
    ["ls node_modules/@instantdb\n", "scope-directory"],
  ];
  for (const [t, id] of cases) {
    assert.equal(norm(f, t), t);
    assert.deepEqual(
      scanLeftovers(f, t).map((l) => l.id),
      [id],
    );
  }
});

test("the MCP server's entity names are renamed like any identifier", () => {
  assert.equal(
    norm(
      "client/packages/mcp/src/a.ts",
      "db.tx.instantTokens[instantTokenEnt.id]; exchangedForInstantCode: InstantError;\n",
    ),
    "db.tx.sidekickTokens[sidekickTokenEnt.id]; exchangedForSidekickCode: SidekickError;\n",
  );
});

test("the CLI's Effect tag ids", () => {
  assert.equal(
    norm(
      "client/packages/cli/src/lib/http.ts",
      "  'instant-cli/new/lib/http/InstantHttp',\n",
    ),
    "  'sidekick-cli/new/lib/http/SidekickHttp',\n",
  );
});

test("SDK identifiers: renamed in client/ and examples/", () => {
  const cases = [
    ["import { InstantSchemaDef } from '@sidekickdb/core';", "import { SidekickSchemaDef } from '@sidekickdb/core';"],
    ["type D = IInstantDatabase<AppSchema>;", "type D = ISidekickDatabase<AppSchema>;"],
    ["export const GET = createInstantRouteHandler({ appId });", "export const GET = createSidekickRouteHandler({ appId });"],
    ["await getUnverifiedUserFromInstantCookie(appId)", "await getUnverifiedUserFromSidekickCookie(appId)"],
    ["const { instantModuleName } = info;", "const { sidekickModuleName } = info;"],
    ["import { InstantError } from './InstantError.ts';", "import { SidekickError } from './SidekickError.ts';"],
    ["this.name = 'InstantAPIError';", "this.name = 'SidekickAPIError';"],
    ["name: 'instantReact',", "name: 'sidekickReact',"],
    ["`InstantQuery` is deprecated", "`SidekickQuery` is deprecated"],
    ["dbAttrToInstantDBAttr(a)", "dbAttrToSidekickDBAttr(a)"],
    ["const _instantStream = 1;", "const _sidekickStream = 1;"],
    ["   * function ConnectToInstant() {", "   * function ConnectToSidekick() {"],
  ];
  for (const [from, to] of cases)
    for (const f of ["client/packages/core/src/a.ts", "examples/x/src/a.tsx", "client/www/app/docs/a/page.md"])
      assert.equal(norm(f, `${from}\n`), `${to}\n`, `${f}: ${from}`);
});

test("SDK identifiers: what stays", () => {
  for (const t of [
    // The word, in English and for a point in time.
    "Instant sync, instantly. const instant = 1;",
    "return dateStrToInstant(s) ?? zonedDateTimeStrToInstant(s);",
    // The product name on its own.
    "Built on InstantDB's engine; type InstantDB = any;",
    // Upper case and environment variables are other rules'.
    "INSTANTLY",
  ])
    assert.equal(normalizeText("client/packages/core/src/a.ts", `${t}\n`).text, `${t}\n`, t);
  // Outside the client workspace and the examples, and in the site's public
  // data files.
  for (const f of [
    "client/www/public/data.json",
    ".github/workflows/x.yml",
    "self-hosting/README.md",
    "UPSTREAM.md",
  ])
    assert.equal(
      normalizeText(f, "InstantSchemaDef\n").text,
      "InstantSchemaDef\n",
      f,
    );
});

test("SDK identifiers: the source files named after them move", () => {
  for (const [from, to] of [
    ["client/packages/core/src/InstantError.ts", "client/packages/core/src/SidekickError.ts"],
    ["client/packages/svelte/src/lib/InstantSvelteDatabase.svelte.ts", "client/packages/svelte/src/lib/SidekickSvelteDatabase.svelte.ts"],
    ["client/packages/react/src/next-ssr/getUserFromInstantCookie.ts", "client/packages/react/src/next-ssr/getUserFromSidekickCookie.ts"],
    ["client/packages/cli/src/util/instantConfig.ts", "client/packages/cli/src/util/sidekickConfig.ts"],
    ["examples/ai-chat/src/components/InstantProvider.tsx", "examples/ai-chat/src/components/SidekickProvider.tsx"],
    ["examples/x/src/lib/instantQuery.ts", "examples/x/src/lib/sidekickQuery.ts"],
  ]) {
    assert.equal(renamePath(from), to, from);
    assert.ok(movedFrom(from), from);
    assert.equal(movedFrom(to), null, to);
  }
  for (const f of [
    "client/www/public/img/InstantLogo.png",
    "client/packages/core/src/instant.ts",
    "server/src/sidekick/InstantThing.clj",
  ])
    assert.equal(renamePath(f), f, f);
});

test("the script-tag (UMD) global is sidekick", () => {
  for (const [f, from, to] of [
    ["client/packages/core/vite.config.ts", "      name: 'instant',", "      name: 'sidekick',"],
    ["client/packages/core/__example__/standalone.umd.html", "      const db = instant.init({", "      const db = sidekick.init({"],
    ["client/www/app/docs/patterns/page.md", "  const { init, id } = instant;", "  const { init, id } = sidekick;"],
    ["client/www/app/getadb/a.md", "`@sidekickdb/core`, `window.instant`,", "`@sidekickdb/core`, `window.sidekick`,"],
    // Not the word, a variable, or another package's config.
    ["client/www/a.md", "const instant = 1; instant.foo; 'instant';", "const instant = 1; instant.foo; 'instant';"],
    ["client/packages/core/src/store.ts", "      return instant;", "      return instant;"],
    ["client/www/app/docs/a/page.md", "GRANT rds_replication TO instant;", "GRANT rds_replication TO instant;"],
    ["examples/x/vite.config.ts", "      name: 'instant',", "      name: 'instant',"],
  ])
    assert.equal(norm(f, `${from}\n`), `${to}\n`, f);
});

test("names that are not ours are left and reported, not rewritten", () => {
  const f = "client/packages/core/src/a.ts";
  for (const [t, why] of [
    ["import { InstantSearch } from 'react-instantsearch';", "'react-instantsearch'"],
    ["const { InstantSearch } = require('react-instantsearch');", "'react-instantsearch'"],
    ["see https://github.com/acme/kit/blob/main/src/InstantThing.ts", "a URL"],
    ["fetch('https://external.com/api/instant')", "a URL"],
    ["fetch('external.com/api/instant')", "a URL"],
    ["import x from '@acme/InstantKit';", "another package's scope"],
    ["const instant = makeClient(); instant.init({});", "a variable named instant"],
  ]) {
    assert.equal(norm(f, `${t}\n`), `${t}\n`, t);
    const l = scanLeftovers(f, `${t}\n`).filter((x) => x.id === "foreign-name");
    assert.equal(l.length, 1, t);
    assert.ok(l[0].hint.includes(why), `${t}: ${l[0].hint}`);
  }
  // A style sheet.
  const css = ".InstantBanner { color: red; }\n";
  assert.equal(norm("client/www/styles/a.css", css), css);
  assert.equal(scanLeftovers("client/www/styles/a.css", css)[0].id, "foreign-name");
  // Ours: relative imports, our packages, aliases, our repository's paths.
  for (const [t, want] of [
    ["import { InstantError } from './InstantError.ts';", "import { SidekickError } from './SidekickError.ts';"],
    ["import { InstantSchemaDef } from '@sidekickdb/core';", "import { SidekickSchemaDef } from '@sidekickdb/core';"],
    ["import { InstantProvider } from '@/components/InstantProvider';", "import { SidekickProvider } from '@/components/SidekickProvider';"],
    ["import { db } from '$lib/db'; type T = InstantSchemaDef;", "import { db } from '$lib/db'; type T = SidekickSchemaDef;"],
  ]) {
    assert.equal(norm(f, `${t}\n`), `${want}\n`, t);
    assert.deepEqual(scanLeftovers(f, `${want}\n`), [], t);
  }
});

test("only SidekickDB's names are rewritten; every name left is reported", () => {
  const f = "client/www/components/search.tsx";
  const left = (t) =>
    scanLeftovers(f, t).filter((l) => l.id === "foreign-name").map((l) => l.hint.split(" ")[0]);
  // A multi-line import from another package: the name stays everywhere in
  // the file, and each use is reported.
  const multi = [
    "import {",
    "  InstantSearch,",
    "  Hits,",
    "} from 'react-instantsearch';",
    "import { InstantError } from '@sidekickdb/core';",
    "export const S = () => <InstantSearch client={c}><Hits /></InstantSearch>;",
    "throw new InstantError('x');",
    "",
  ].join("\n");
  const out = norm(f, multi);
  assert.ok(out.includes("  InstantSearch,"), out);
  assert.ok(out.includes("<InstantSearch client={c}><Hits /></InstantSearch>"), out);
  assert.ok(out.includes("import { SidekickError } from '@sidekickdb/core';"), out);
  assert.ok(out.includes("throw new SidekickError('x');"), out);
  assert.deepEqual(left(out), ["InstantSearch", "InstantSearch", "InstantSearch"]);
  // A one-line import: the next line's use stays too.
  const one = "import { InstantSearch } from 'react-instantsearch';\n<InstantSearch />\n";
  assert.equal(norm(f, one), one);
  assert.equal(left(one).length, 2);
  // Default, namespace, type and re-exported names from another package.
  for (const t of [
    "import InstantKit from 'kit';\nnew InstantKit();\n",
    "import * as InstantNs from 'kit';\nInstantNs.x;\n",
    "import type { InstantType } from 'kit';\nlet a: InstantType;\n",
    "export { InstantThing } from 'kit';\n",
  ])
    assert.equal(norm(f, t), t, t);
  // A class name in a string or CSS-in-JS: not ours, so left and reported.
  for (const t of [
    '<div className="ais-InstantSearch" />\n',
    "const css = `.ais-InstantSearch-input { color: red; }`;\n",
    "const cls = 'InstantBanner';\n",
  ]) {
    assert.equal(norm(f, t), t, t);
    assert.ok(left(t).length >= 1, t);
  }
  // A name the file defines or imports from a local module is ours.
  for (const [t, want] of [
    ["export class InstantThing {}\nnew InstantThing();\n", "export class SidekickThing {}\nnew SidekickThing();\n"],
    ["import { InstantWidget } from '@lib/widget';\n<InstantWidget />\n", "import { SidekickWidget } from '@lib/widget';\n<SidekickWidget />\n"],
    ["import { useInstantThing } from './hooks';\n", "import { useSidekickThing } from './hooks';\n"],
  ]) {
    assert.equal(norm(f, t), want, t);
    assert.deepEqual(left(want), [], t);
  }
  // A name that is in none of these is reported, not rewritten.
  const unknown = "type T = InstantNewThing;\n";
  assert.equal(norm(f, unknown), unknown);
  assert.deepEqual(left(unknown), ["InstantNewThing"]);
  // sdk-identifier-end is reported too when it leaves a match.
  const end = "import { ConnectToInstant } from 'kit';\n";
  assert.equal(norm(f, end), end);
  assert.ok(left(end).includes("ConnectToInstant"));
});

test("upstream's imports of our packages make the names ours", () => {
  // An upstream-shaped source file: the import says @instantdb/core.
  const src = [
    "import { InstantSchemaDef, InstantFoo } from '@instantdb/core';",
    "import type { InstantRules } from '@instantdb/admin';",
    "import { readInstantConfigFile } from 'instant-cli/util';",
    "const a: InstantSchemaDef = x;",
    "export type B = InstantFoo | InstantRules;",
    "",
  ].join("\n");
  const want = [
    "import { SidekickSchemaDef, SidekickFoo } from '@sidekickdb/core';",
    "import type { SidekickRules } from '@sidekickdb/admin';",
    "import { readSidekickConfigFile } from '@sidekickdb/cli/util';",
    "const a: SidekickSchemaDef = x;",
    "export type B = SidekickFoo | SidekickRules;",
    "",
  ].join("\n");
  const f = "client/packages/react/src/a.ts";
  assert.equal(norm(f, src), want);
  assert.deepEqual(scanLeftovers(f, want), []);
  // A docs sample with an @instantdb/react import.
  const md = [
    "```tsx",
    "import { init, InstantReactWebDatabase } from '@instantdb/react';",
    "type DB = InstantReactWebDatabase<typeof schema>;",
    "```",
    "",
  ].join("\n");
  assert.equal(
    norm("client/www/app/docs/a/page.md", md),
    md.replace(/@instantdb\/react/, "@sidekickdb/react").replaceAll("InstantReactWebDatabase", "SidekickReactWebDatabase"),
  );
  // A third-party scope under the old name is not ours.
  const other = "import { InstantThing } from '@instantdb/eventsource';\n";
  assert.equal(normalizeText(f, other).text, other);
});

test("normalizing twice equals normalizing once", () => {
  const fixtures = [
    ["client/packages/react/src/a.ts", "import { InstantSchemaDef } from '@instantdb/core';\nconst a: InstantSchemaDef = x;\n"],
    ["client/www/components/search.tsx", "import {\n  InstantSearch,\n} from 'react-instantsearch';\n<InstantSearch />\nnew InstantError('x');\n"],
    ["client/www/app/docs/a/page.md", "Use `InstantSchemaDef`.\n```ts\nimport { i } from '@instantdb/react';\nconst db = init<InstantSchema>({});\n```\n"],
    ["examples/x/src/app/api/instant/route.ts", "import { createInstantRouteHandler } from '@instantdb/react/nextjs';\nexport const { POST } = createInstantRouteHandler({ appId });\n"],
    ["client/packages/core/vite.config.ts", "      name: 'instant',\n"],
    ["client/packages/mcp/src/a.ts", "db.tx.instantTokens[instantTokenEnt.id]; // https://x.com/InstantFoo\n"],
  ];
  for (const [f, t] of fixtures) {
    const once = normalizeText(f, t).text;
    assert.equal(normalizeText(f, once).text, once, f);
  }
});

test("prose, comments and members do not make a name ours", () => {
  const left = (f, t) =>
    scanLeftovers(f, t).filter((l) => l.id === "foreign-name").map((l) => l.hint.split(" ")[0]);
  for (const [f, t] of [
    ["client/www/app/docs/a/page.md", "the class InstantSearch from Algolia's widget kit\n\n<InstantSearch />\n"],
    ["client/www/app/docs/a/page.md", "let InstantSearch be the root\n"],
    ["client/www/components/a.tsx", "// see interface InstantMeta in the vendor docs\nlet v: InstantMeta;\n"],
    ["client/www/components/a.tsx", "/* type InstantMeta */\nlet v: InstantMeta;\n"],
  ]) {
    assert.equal(norm(f, t), t, t);
    assert.ok(left(f, t).length >= 1, t);
  }
  // A member of another object, even when a variable takes its name.
  const member = "const InstantSearch = window.algolia.InstantSearch;\n";
  const out = norm("client/www/components/a.tsx", member);
  assert.equal(out, "const SidekickSearch = window.algolia.InstantSearch;\n");
  assert.deepEqual(left("client/www/components/a.tsx", out), ["InstantSearch"]);
  // A definition in a Markdown code fence counts.
  const fenced = "```ts\nclass InstantThing {}\nnew InstantThing();\n```\n";
  assert.equal(
    norm("client/www/app/docs/a/page.md", fenced),
    fenced.replaceAll("InstantThing", "SidekickThing"),
  );
});

test("SDK_IDENTIFIERS matches the tree", () => {
  const renamed = (n) =>
    n === "ConnectToInstant"
      ? "ConnectToSidekick"
      : n.replace(/([Ii])nstant(?=[A-Z])/g, (_w, i) => (i === "I" ? "Sidekick" : "sidekick"));
  // Not in the tree on purpose: upstream code SidekickDB deleted.
  const explained = new Set(["instantRepo"]);
  const out = execFileSync("git", ["grep", "-ohP", "[\\w$]*[Ss]idekick[\\w$]*", "--", "client", "examples"], {
    encoding: "utf8",
    maxBuffer: 1e9,
  });
  const have = new Set(out.split("\n"));
  const missing = SDK_IDENTIFIERS.filter((n) => !explained.has(n) && !have.has(renamed(n)));
  assert.deepEqual(missing, []);
  assert.equal(new Set(SDK_IDENTIFIERS).size, SDK_IDENTIFIERS.length);
});

test("an allowlist entry under an old path protects the moved file", () => {
  const byPath = allowlistByPath([
    ["client/packages/react/src/next-ssr/getUserFromInstantCookie.ts", /keep InstantThing/, "why"],
  ]);
  for (const f of [
    "client/packages/react/src/next-ssr/getUserFromInstantCookie.ts",
    "client/packages/react/src/next-ssr/getUserFromSidekickCookie.ts",
  ])
    assert.equal(lineIsProtected(f, "// keep InstantThing\n", byPath), "why", f);
  assert.equal(lineIsProtected("client/packages/core/src/a.ts", "// keep InstantThing\n", byPath), null);
});

test("starter routes: /api/instant becomes /api/sidekick", () => {
  for (const [from, to] of [
    ["  firstPartyPath: '/api/instant',", "  firstPartyPath: '/api/sidekick',"],
    ["import { Route as ApiInstantRouteImport } from './routes/api/instant'", "import { Route as ApiSidekickRouteImport } from './routes/api/sidekick'"],
    ["// src/app/api/instant/route.ts", "// src/app/api/sidekick/route.ts"],
    ["// app/api/instant-webhook/route.ts", "// app/api/sidekick-webhook/route.ts"],
    ["fetch('/api/instantly')", "fetch('/api/instantly')"],
    ["/api/instant_x", "/api/instant_x"],
  ])
    assert.equal(norm("examples/x/src/a.ts", `${from}\n`), `${to}\n`, from);
  for (const [from, to] of [
    ["examples/ai-chat/src/app/api/instant/route.ts", "examples/ai-chat/src/app/api/sidekick/route.ts"],
    ["examples/tanstack-start/src/routes/api/instant.ts", "examples/tanstack-start/src/routes/api/sidekick.ts"],
  ])
    assert.equal(renamePath(from), to, from);
});

test("session versions keys are renamed for several value shapes", () => {
  const f = "client/packages/newfw/src/a.ts";
  for (const [t, want] of [
    [
      "  '@instantdb/core': coreVersion,\n",
      "  '@sidekickdb/core': coreVersion,\n",
    ],
    [
      "  '@instantdb/core': pkg.version,\n",
      "  '@sidekickdb/core': pkg.version,\n",
    ],
    ["  '@instantdb/core': '1.2.3',\n", "  '@sidekickdb/core': '1.2.3',\n"],
  ]) {
    assert.equal(norm(f, t), want);
  }
  // A package that is not ours is left alone and reported.
  const t = "  '@instantdb/newfw': version,\n";
  assert.equal(norm(f, t), t);
  assert.deepEqual(
    scanLeftovers(f, t).map((l) => l.id),
    ["unknown-scoped-package"],
  );
});

test("an exact-version dependency in a package.json is renamed", () => {
  const pkg =
    '{\n  "dependencies": {\n    "@instantdb/core": "1.2.3",\n    "@instantdb/react": "^1.2.3"\n  }\n}\n';
  const out = norm("examples/foo/package.json", pkg);
  assert.equal(
    out,
    '{\n  "dependencies": {\n    "@sidekickdb/core": "1.2.3",\n    "@sidekickdb/react": "^1.2.3"\n  }\n}\n',
  );
  assert.deepEqual(
    scanLeftovers("examples/foo/package.json", pkg).map((l) => l.id),
    ["scoped-package", "scoped-package"],
  );
  assert.deepEqual(scanLeftovers("examples/foo/package.json", out), []);
  assert.match(
    norm("client/packages/react/package.json", pkg),
    /"@sidekickdb\/core": "workspace:\*"/,
  );
});

test("docs links get SidekickDB's host only in the listed paths", () => {
  const cases = [
    [
      "examples/vite-react/src/instant.perms.ts",
      "// Docs: https://www.instantdb.com/docs/permissions\n",
      "// Docs: https://sidekickdb.co/docs/permissions\n",
    ],
    [
      "client/www/lib/intern/sidekick-rules.md",
      "- [Auth](https://www.instantdb.com/docs/auth/magic-codes.md): x\n",
      "- [Auth](https://sidekickdb.co/docs/auth/magic-codes.md): x\n",
    ],
    [
      "client/packages/cli/src/a.ts",
      "see http://instantdb.com/docs/cli#push and https://instantdb.com/docs\n",
      "see https://sidekickdb.co/docs/cli#push and https://sidekickdb.co/docs\n",
    ],
    [
      "examples/bun-react/src/App.tsx",
      '<a href="https://www.instantdb.com/docs">\n',
      '<a href="https://sidekickdb.co/docs">\n',
    ],
    [
      "client/www/app/docs/a/page.md",
      "[x](https://www.instantdb.com/docs/x.md)\n",
      "[x](https://sidekickdb.co/docs/x.md)\n",
    ],
    [
      "client/packages/mcp/src/index.ts",
      "    https://instantdb.com/docs/instaql`,\n",
      // SideQL rename, step 4: the page's path too.
      "    https://sidekickdb.co/docs/sideql`,\n",
    ],
    [
      "client/www/components/dash/Onboarding.tsx",
      '<a href="https://www.instantdb.com/docs/auth">\n',
      '<a href="https://sidekickdb.co/docs/auth">\n',
    ],
    [
      "client/sandbox/react-nextjs/instant.perms.ts",
      "// Docs: https://www.instantdb.com/docs/permissions\n",
      "// Docs: https://sidekickdb.co/docs/permissions\n",
    ],
    [
      "examples/stripe-credits/src/instant.schema.ts",
      "// Docs: https://www.instantdb.com/docs/modeling-data\n",
      "// Docs: https://sidekickdb.co/docs/modeling-data\n",
    ],
  ];
  for (const [f, t, want] of cases) {
    assert.equal(norm(f, t), want, f);
    assert.deepEqual(scanLeftovers(f, want), [], f);
  }
  // Outside the listed paths, and paths that only start with "/docs", stay.
  for (const [f, t] of [
    ["self-hosting/README.md", "https://www.instantdb.com/docs/x\n"],
    // Files another card deletes or renames keep their links until then.
    ["client/packages/mcp/README.md", "https://www.instantdb.com/docs/x\n"],
    ["client/packages/react/src/a.ts", "https://www.instantdb.com/docs/x\n"],
    ["client/packages/platform/src/other.ts", "https://instantdb.com/docs\n"],
    ["client/packages/cli/src/a.ts", "https://www.instantdb.com/docsearch\n"],
  ]) {
    assert.equal(norm(f, t), t, f);
  }
});

test("links to upstream's repository get SidekickDB's in the docs-host paths", () => {
  const f = "client/www/components/marketingUi.tsx";
  for (const [t, want] of [
    [
      '<NavLink href="https://github.com/instantdb/instant">\n',
      '<NavLink href="https://github.com/SidekickDB/sidekick">\n',
    ],
    [
      "href: 'https://github.com/instantdb/instant/tree/main/client/sandbox/x',\n",
      "href: 'https://github.com/SidekickDB/sidekick/tree/main/client/sandbox/x',\n",
    ],
    [
      "[deps](https://github.com/instantdb/instant/blob/main/server/deps.edn)\n",
      "[deps](https://github.com/SidekickDB/sidekick/blob/main/server/deps.edn)\n",
    ],
  ]) {
    assert.equal(norm(f, t), want, t);
  }
  // Pull requests, issues, other branches and other repositories stay.
  for (const t of [
    "// https://github.com/instantdb/instant/pull/505\n",
    "see https://github.com/instantdb/instant/issues/1\n",
    "https://github.com/instantdb/instant/tree/some-branch/x\n",
    "git clone https://github.com/instantdb/instant-examples\n",
  ]) {
    assert.equal(norm(f, t), t, t);
  }
  // Outside the docs-host paths nothing is rewritten.
  const t = '"https://github.com/instantdb/instant"\n';
  assert.equal(norm("client/packages/react/src/a.ts", t), t);
});

test("the docs sample marker is SidekickDB's in the docs pages and Fence.jsx", () => {
  for (const f of [
    "client/www/app/docs/init/page.md",
    "client/www/components/docs/Fence.jsx",
  ]) {
    assert.equal(norm(f, "// Instant app\n"), "// SidekickDB app\n", f);
  }
  assert.equal(
    norm("client/www/components/x.tsx", "// Instant app\n"),
    "// Instant app\n",
  );
  // Only the marker itself, not a longer word.
  for (const t of ["// Instant apps\n", "// Instant app-wide\n"]) {
    assert.equal(norm("client/www/app/docs/a/page.md", t), t, t);
  }
});

test("host rules run before the path rules: one pass, stable", () => {
  const f = "client/www/components/x.tsx";
  for (const [t, want] of [
    [
      "https://github.com/instantdb/instant/tree/main/client/packages/create-instant-app\n",
      "https://github.com/SidekickDB/sidekick/tree/main/client/packages/create-sidekick-app\n",
    ],
    [
      "https://github.com/instantdb/instant/tree/main/client/packages/create-instant-app/src\n",
      "https://github.com/SidekickDB/sidekick/tree/main/client/packages/create-sidekick-app/src\n",
    ],
    [
      "https://www.instantdb.com/docs/create-instant-app\n",
      "https://sidekickdb.co/docs/create-sidekick-app\n",
    ],
    [
      "https://github.com/instantdb/instant/pull/505\n",
      "https://github.com/instantdb/instant/pull/505\n",
    ],
  ]) {
    const once = norm(f, t);
    assert.equal(once, want, t);
    assert.equal(norm(f, once), once, t);
  }
});

test("upstream GitHub links repo-link leaves alone are leftovers", () => {
  const f = "client/www/components/x.tsx";
  for (const t of [
    "https://github.com/instantdb/instant/\n",
    "https://github.com/instantdb/instant.git\n",
    "http://github.com/instantdb/instant\n",
    "see github.com/instantdb/instant\n",
    "https://www.github.com/instantdb/instant\n",
    "https://github.com/InstantDB/instant\n",
    "https://github.com/instantdb/instant/commits/main\n",
    "https://github.com/instantdb/instant/issues\n",
    "https://github.com/instantdb/instant/pull/12\n",
    "git clone https://github.com/instantdb/instant-examples\n",
    "https://github.com/instantdb\n",
    "[org](https://github.com/InstantDB)\n",
  ]) {
    const out = norm(f, t);
    assert.deepEqual(
      scanLeftovers(f, out).map((l) => l.id),
      ["upstream-repo-link"],
      t,
    );
  }
  // Rewritten links and links outside the docs-host paths are not reported.
  assert.deepEqual(
    scanLeftovers(f, norm(f, "https://github.com/instantdb/instant\n")),
    [],
  );
  assert.deepEqual(
    scanLeftovers(
      "client/packages/react/src/a.ts",
      "// https://github.com/instantdb/instant/pull/1\n",
    ),
    [],
  );
});

test("every DOCS_HOST_PENDING entry still names a tracked file", () => {
  const tracked = execFileSync("git", ["ls-files"], {
    cwd: new URL("../..", import.meta.url),
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  for (const p of DOCS_HOST_PENDING) {
    assert.ok(
      tracked.some((f) => (p.endsWith("/") ? f.startsWith(p) : f === p)),
      `${p} is gone: remove it from DOCS_HOST_PENDING`,
    );
  }
});

test("other instantdb.com links in the docs-host paths are leftovers", () => {
  const f = "examples/expo/README.md";
  for (const t of [
    "Get started at https://instantdb.com\n",
    "Open https://www.instantdb.com/dash to see your app\n",
    "Read https://www.instantdb.com/essays/next_firebase\n",
    "Docs: instantdb.com/docs/permissions\n",
  ]) {
    assert.equal(norm(f, t), t);
    assert.deepEqual(
      scanLeftovers(f, t).map((l) => l.id),
      ["instant-site-link"],
      t,
    );
  }
  // Other hosts and addresses on the same domain are not links to the site.
  for (const t of [
    "fetch('https://api.instantdb.com/examples/mma')\n",
    "mail founders@instantdb.com\n",
  ]) {
    assert.deepEqual(scanLeftovers(f, t), [], t);
  }
  // Outside the listed paths nothing is reported.
  assert.deepEqual(
    scanLeftovers("client/packages/react/README.md", "https://instantdb.com\n"),
    [],
  );
});

test("server namespaces: the source directories move", () => {
  for (const [from, to] of [
    ["server/src/instant/core.clj", "server/src/sidekick/core.clj"],
    [
      "server/src/instant/model/app_user.clj",
      "server/src/sidekick/model/app_user.clj",
    ],
    ["server/test/instant/test_core.clj", "server/test/sidekick/test_core.clj"],
    [
      "server/src/java/instant/jdbc/WalEntry.java",
      "server/src/java/sidekick/jdbc/WalEntry.java",
    ],
  ]) {
    assert.equal(renamePath(from), to);
    assert.ok(isMoveTarget(to), to);
  }
  // Not moved: the rest of server/, and the migrations.
  for (const f of [
    "server/src/tool.clj",
    "server/src/instantdb/a.clj",
    "server/resources/migrations/01_bootstrap.up.sql",
  ])
    assert.equal(renamePath(f), f);
});

test("server namespaces: ns forms, requires, symbols, keywords, imports", () => {
  // Lines from server/src and server/test, before the move. The rules give
  // the same result under the old and the new path (a sync normalizes both).
  const lines = [
    // Split so that `git grep "(ns instant\."` finds no namespace left.
    ["(ns " + "instant.core", "(ns sidekick.core"],
    [
      "   [instant.model.app-user :as app-user-model]",
      "   [sidekick.model.app-user :as app-user-model]",
    ],
    [
      "   (instant.grpc InvalidatorSubscribe PackedWalRecord SlotDisconnect)",
      "   (sidekick.grpc InvalidatorSubscribe PackedWalRecord SlotDisconnect)",
    ],
    ["   (instant SocketWrapper)", "   (sidekick SocketWrapper)"],
    ["   (instant.work_queue WorkQueue)", "   (sidekick.work_queue WorkQueue)"],
    [
      "  (instant.isn/->ISN (.readInt data-input)",
      "  (sidekick.isn/->ISN (.readInt data-input)",
    ],
    [
      "              (is (= :instant.util.exception/validation-failed",
      "              (is (= :sidekick.util.exception/validation-failed",
    ],
    [
      "  (tap> @instant.reactive.store/store)",
      "  (tap> @sidekick.reactive.store/store)",
    ],
    [
      "      (@(resolve 'instant.core/shutdown-hook))))))",
      "      (@(resolve 'sidekick.core/shutdown-hook))))))",
    ],
    [
      "  (delay (requiring-resolve 'instant.jdbc.sql/isn->composite-str)))",
      "  (delay (requiring-resolve 'sidekick.jdbc.sql/isn->composite-str)))",
    ],
    [
      '(def send-messages (delay (resolve (symbol "instant.reactive.sse/send-messages-callable"))))',
      '(def send-messages (delay (resolve (symbol "sidekick.reactive.sse/send-messages-callable"))))',
    ],
    [
      '                        :socketFactory "instant.SocketWrapper")',
      '                        :socketFactory "sidekick.SocketWrapper")',
    ],
    [
      '       (= "instant.webhook_sender.WebhookAttempt" (.getName ^Class (class v)))))',
      '       (= "sidekick.webhook_sender.WebhookAttempt" (.getName ^Class (class v)))))',
    ],
    [
      "   :methods [^{:static true} [addsocket [instant.socketutil.CountingSocket] void]]))",
      "   :methods [^{:static true} [addsocket [sidekick.socketutil.CountingSocket] void]]))",
    ],
    [
      '                   [{:path "instant.jdb.wal.replication-latency-bytes"',
      '                   [{:path "sidekick.jdb.wal.replication-latency-bytes"',
    ],
    [
      '    (= "test" (System/getProperty "instant.env")) :test',
      '    (= "test" (System/getProperty "sidekick.env")) :test',
    ],
    [
      '  (reload/reload {:only #"instant\\..*-test"})',
      '  (reload/reload {:only #"sidekick\\..*-test"})',
    ],
    [
      '                      (slurp (io/resource "instant/config.clj"))))))',
      '                      (slurp (io/resource "sidekick/config.clj"))))))',
    ],
    [
      '  (let [names (->> (slurp "src/instant/core.clj")',
      '  (let [names (->> (slurp "src/sidekick/core.clj")',
    ],
    [
      ";; ISN is a Clojure deftype in instant.isn; we can't :import it here because",
      ";; ISN is a Clojure deftype in sidekick.isn; we can't :import it here because",
    ],
  ];
  for (const f of [
    "server/src/instant/a.clj",
    "server/src/sidekick/a.clj",
    "server/test/instant/a_test.clj",
    "server/src/tool.clj",
  ])
    for (const [from, to] of lines)
      assert.equal(norm(f, `${from}\n`), `${to}\n`, f);
});

test("server namespaces: a link to upstream's file keeps upstream's path", () => {
  const keep = [
    ";; https://github.com/instantdb/instant/blob/main/server/src/instant/core.clj",
    ";; see github.com/instantdb/instant/tree/main/server/test/instant/db",
  ];
  for (const l of keep)
    assert.equal(norm("server/src/instant/a.clj", `${l}\n`), `${l}\n`, l);
  // Outside a link the same path is SidekickDB's.
  assert.equal(
    norm(
      "server/README.md",
      "see src/instant/core.clj and (ns " + "instant.core)\n",
    ),
    "see src/sidekick/core.clj and (ns sidekick.core)\n",
  );
});

test("server namespaces: entry points and tool configuration", () => {
  const cases = [
    [
      "server/deps.edn",
      '                  :main-opts ["-m" "instant.test-core"]',
      '                  :main-opts ["-m" "sidekick.test-core"]',
    ],
    [
      "server/deps.edn",
      '                  :jvm-opts ["-Dinstant.env=test"',
      '                  :jvm-opts ["-Dsidekick.env=test"',
    ],
    [
      "server/deps.edn",
      ' :main-opts ["-m" "instant.core"]}',
      ' :main-opts ["-m" "sidekick.core"]}',
    ],
    [
      "server/build.clj",
      "           :main 'instant.core",
      "           :main 'sidekick.core",
    ],
    [
      "server/build.clj",
      '  (b/javac {:src-dirs ["src/java/instant/socketutil"]',
      '  (b/javac {:src-dirs ["src/java/sidekick/socketutil"]',
    ],
    ["server/Dockerfile.self-hosted", "    instant.core", "    sidekick.core"],
    [
      "server/Makefile",
      "\tTEST=true clojure -X:test instant.test-core/-main+",
      "\tTEST=true clojure -X:test sidekick.test-core/-main+",
    ],
    [
      "server/scripts/clone_app.sh",
      "  -M -m instant.scripts.clone-app",
      "  -M -m sidekick.scripts.clone-app",
    ],
    [
      "server/.clj-kondo/config.edn",
      " :hooks {:analyze-call {instant.jdbc.sql/defsql hooks.defsql/defsql",
      " :hooks {:analyze-call {sidekick.jdbc.sql/defsql hooks.defsql/defsql",
    ],
    [
      "server/resources/data_readers.clj",
      "{instant instant.util.date/parse-instant}",
      "{sidekick/time sidekick.util.date/parse-time}",
    ],
    [
      "server/src/java/instant/Logfmt.java",
      "package instant;",
      "package sidekick;",
    ],
    [
      "server/src/java/instant/jdbc/WalEntry.java",
      "package instant.jdbc;",
      "package sidekick.jdbc;",
    ],
    [
      "server/src/java/instant/SocketWrapper.java",
      "import instant.socketutil.CountingSocket;",
      "import sidekick.socketutil.CountingSocket;",
    ],
    [
      "server/README.md",
      "In `src/instant/config.clj`, change `server-origin` to",
      "In `src/sidekick/config.clj`, change `server-origin` to",
    ],
    [
      "server/dev-llm-rules.md",
      "## Tests (`/test/instant/`)",
      "## Tests (`/test/sidekick/`)",
    ],
  ];
  for (const [f, from, to] of cases)
    assert.equal(norm(f, `${from}\n`), `${to}\n`, f);
});

test("server namespaces: java.time.Instant is never touched", () => {
  // Lines from server/src and server/test.
  const keep = [
    "        (.withIssuedAt (java.time.Instant/now))",
    "   (java.time Instant)",
    "   (java.time Duration Instant)",
    "            start (Instant/now)",
    "  ([^Instant now {:keys [expires_at]}]",
    "  (.toInstant (.parse rfc822-format s)))",
    "   (not (.isAfter (Timestamp/.toInstant expires_at) now))))",
    "      :date (if (instance? Instant x)",
    '(def ^{:tag Instant} pg-epoch (Instant/parse "2000-01-01T00:00:00Z"))',
    '      "epoch" (Instant/ofEpochMilli 0)',
    ';; {"google.com/.well-known/..." {:data {...}, :date #obj[java.time.Instant...]}',
    "  (ZonedDateTime/ofInstant t (ZoneId/of \"UTC\")))",
    "  (Instant/.toEpochMilli (:tx-created-at (first batch)))",
  ];
  for (const f of [
    "server/src/instant/a.clj",
    "server/test/sidekick/a_test.clj",
  ])
    for (const l of keep) assert.equal(norm(f, `${l}\n`), `${l}\n`, l);
});

test("server namespaces: names that only look like namespaces stay", () => {
  const keep = [
    // Hosts, emails, other names. SQL names and Postgres settings are
    // renamed by SQL_RULES (see "SQL names" below).
    '    :prod {"instant-storage" "https://files.instantdb.com"}',
    '  "/etc/sysctl.d/99-instant.conf":',
    "  - image: ghcr.io/instantdb/server",
    // The CLI's config files.
    "Copy instant.schema.ts and instant.perms.ts, or instant.config.ts.",
  ];
  for (const l of keep)
    assert.equal(norm("server/src/instant/a.clj", `${l}\n`), `${l}\n`, l);
  // Applied migrations are history.
  for (const l of [
    "select current_setting('instant.wal_msg_app_id', true)",
    "-- see instant.core",
  ])
    assert.equal(
      normalizeText("server/resources/migrations/110_x.up.sql", `${l}\n`).text,
      `${l}\n`,
    );
});

test("server namespaces: outside server/ only by directory or entry point", () => {
  const cases = [
    [
      "client/www/lib/schema.tsx",
      "// Make sure any changes here match changes to instant.model.schema in Clojure",
      "// Make sure any changes here match changes to sidekick.model.schema in Clojure",
    ],
    [
      "client/scripts/sidekick-release-npm.mjs",
      "// literal in these files (what instant.util.semver accepts: x.y.z, optional",
      "// literal in these files (what sidekick.util.semver accepts: x.y.z, optional",
    ],
    [
      "client/scripts/sidekick-release-npm.mjs",
      '    "server/src/instant/reactive/session.clj",',
      '    "server/src/sidekick/reactive/session.clj",',
    ],
    [
      "scripts/smoke/two-node/compose.two-node.yml",
      "      # Turns on the swarm branch of instant.reactive.ephemeral/init-hz: it",
      "      # Turns on the swarm branch of sidekick.reactive.ephemeral/init-hz: it",
    ],
    [
      "self-hosting/docker-compose.yml",
      "    command: java -Dinstant.env=prod -cp app.jar instant.core",
      "    command: java -Dsidekick.env=prod -cp app.jar sidekick.core",
    ],
    [
      ".github/workflows/sidekick-two-node-smoke.yml",
      "      - 'server/src/instant/jdbc/**'",
      "      - 'server/src/sidekick/jdbc/**'",
    ],
  ];
  for (const [f, from, to] of cases)
    assert.equal(norm(f, `${from}\n`), `${to}\n`, f);
  // A JavaScript variable, a host, a member and a client directory (a config
  // file name is the config-file rule's).
  for (const l of [
    "      const db = instant.connect({",
    "    expect(() => websocketURIFromAPIURI('instant.dev')).toThrow(",
    "const x = instant.config;",
    "examples/app/src/instant/db.ts",
  ])
    assert.equal(norm("client/packages/core/src/a.ts", `${l}\n`), `${l}\n`, l);
  // Untouched files keep upstream's names.
  const t = "(ns " + "instant.core)\nserver/src/instant/core.clj\n";
  for (const f of ["UPSTREAM.md", "scripts/upstream/check.mjs"])
    assert.equal(normalizeText(f, t).text, t, f);
});

test("SQL names: tables, namespaces, aliases, settings and locks in server/", () => {
  const cases = [
    [
      "  select id from instant_users where email = ?",
      "  select id from sidekick_users where email = ?",
    ],
    [
      "   [instant.model.instant-user :as instant-user-model]",
      "   [sidekick.model.sidekick-user :as sidekick-user-model]",
    ],
    [
      "(ns instant.model.instant-user-test",
      "(ns sidekick.model.sidekick-user-test",
    ],
    [
      "    {:delete-from :instant-oauth-app-client-secrets :where [:= :id id]}",
      "    {:delete-from :sidekick-oauth-app-client-secrets :where [:= :id id]}",
    ],
    [
      "  :from :instant_user_oauth_refresh_tokens",
      "  :from :sidekick_user_oauth_refresh_tokens",
    ],
    [
      "  [:cast status :instant_oauth_app_redirect_status]",
      "  [:cast status :sidekick_oauth_app_redirect_status]",
    ],
    [
      "(defn get-by-instant-user-id [{:keys [user-id]}]",
      "(defn get-by-sidekick-user-id [{:keys [user-id]}]",
    ],
    [
      '  {:name "oauth/updating-email-for-instant_user"}',
      '  {:name "oauth/updating-email-for-sidekick_user"}',
    ],
    [
      "  (ex/assert-record! login :instant-cli-login {})",
      "  (ex/assert-record! login :sidekick-cli-login {})",
    ],
    [
      '   opts {"metadata" {"instant_user_id" id}}',
      '   opts {"metadata" {"sidekick_user_id" id}}',
    ],
    [
      "        (get-in event [:data :object :metadata :instant_org_id])",
      "        (get-in event [:data :object :metadata :sidekick_org_id])",
    ],
    // Postgres settings, in every spelling a Clojure file can use.
    [
      "  select set_config('instant.wal_msg_app_id', ?::text, true) as app_id_config,",
      "  select set_config('sidekick.wal_msg_app_id', ?::text, true) as app_id_config,",
    ],
    [
      '  {:select [[[:set_config "instant.allow_system_catalog_app_attr_update" "true" true]]]}',
      '  {:select [[[:set_config "sidekick.allow_system_catalog_app_attr_update" "true" true]]]}',
    ],
    [
      "  (set-config :instant.wal_msg_app_id app-id)",
      "  (set-config :sidekick.wal_msg_app_id app-id)",
    ],
    [
      "  select current_setting(instant.wal_msg_log_to_table)",
      "  select current_setting(sidekick.wal_msg_log_to_table)",
    ],
    [
      '  ["SELECT pg_advisory_xact_lock(hashtext(?))" "instant-config-bootstrap"]',
      '  ["SELECT pg_advisory_xact_lock(hashtext(?))" "sidekick-config-bootstrap"]',
    ],
    [
      "  (hashtext 'instant-system-catalog-migration')",
      "  (hashtext 'sidekick-system-catalog-migration')",
    ],
    // The development database.
    [
      '                "jdbc:postgresql://localhost:5432/instant")]',
      '                "jdbc:postgresql://localhost:5432/sidekick")]',
    ],
    [
      '      DATABASE_URL: "postgresql://instant:pass@postgres:5432/instant"',
      '      DATABASE_URL: "postgresql://sidekick:pass@postgres:5432/sidekick"',
    ],
    [
      '\tmigrate -database "postgresql://localhost:5432/instant?sslmode=disable" up',
      '\tmigrate -database "postgresql://localhost:5432/sidekick?sslmode=disable" up',
    ],
    ["      POSTGRES_USER: instant", "      POSTGRES_USER: sidekick"],
    [
      '      test: ["CMD", "pg_isready", "-U", "instant"]',
      '      test: ["CMD", "pg_isready", "-U", "sidekick"]',
    ],
    ["\tpsql -h localhost -d instant", "\tpsql -h localhost -d sidekick"],
  ];
  for (const [before, after] of cases)
    assert.equal(norm("server/src/instant/a.clj", `${before}\n`), `${after}\n`);
  // Names that are not the renamed SQL objects stay.
  for (const l of [
    '  (str "instant-storage-" id)',
  ])
    assert.equal(norm("server/src/instant/a.clj", `${l}\n`), `${l}\n`, l);
});

test("SQL names: migrations before the rename are history, later ones are renamed", () => {
  const sql = [
    "select current_setting('instant.wal_msg_app_id', true);",
    "alter table instant_users add column x text;",
  ].join("\n");
  const renamed = [
    "select current_setting('sidekick.wal_msg_app_id', true);",
    "alter table sidekick_users add column x text;",
  ].join("\n");
  for (const f of [
    "server/resources/migrations/01_bootstrap.up.sql",
    "server/resources/migrations/126_indexing_jobs_available_index.down.sql",
    // It renames the old names, so it names them.
    "server/resources/migrations/127_sidekick_names.up.sql",
    "server/resources/migrations/127_sidekick_names.down.sql",
  ])
    assert.equal(normalizeText(f, sql).text, sql, f);
  for (const f of [
    "server/resources/migrations/127_upstream_change.up.sql",
    "server/resources/migrations/131_later.down.sql",
  ])
    assert.equal(norm(f, sql), renamed, f);
});

test("SQL names: the model files move to their table's new name", () => {
  for (const [from, to] of [
    [
      "server/src/instant/model/instant_user.clj",
      "server/src/sidekick/model/sidekick_user.clj",
    ],
    [
      "server/src/sidekick/model/instant_user.clj",
      "server/src/sidekick/model/sidekick_user.clj",
    ],
    [
      "server/src/instant/model/instant_personal_access_token.clj",
      "server/src/sidekick/model/sidekick_personal_access_token.clj",
    ],
    [
      "server/test/instant/model/instant_user_test.clj",
      "server/test/sidekick/model/sidekick_user_test.clj",
    ],
  ]) {
    assert.equal(renamePath(from), to);
    assert.ok(movedFrom(from), from);
  }
  // Other models keep their name.
  assert.equal(
    renamePath("server/src/instant/model/app_user.clj"),
    "server/src/sidekick/model/app_user.clj",
  );
});

test("stack names: database, user, buckets and the swarm stack in self-hosting/", () => {
  const cases = [
    [
      "      POSTGRES_USER: ${POSTGRES_USER:-instant}",
      "      POSTGRES_USER: ${POSTGRES_USER:-sidekick}",
    ],
    [
      '      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER:-instant}"]',
      '      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER:-sidekick}"]',
    ],
    [
      '      DATABASE_URL: "postgresql://${POSTGRES_USER:-instant}:${POSTGRES_PASSWORD:-pass}@postgres:5432/${POSTGRES_DB:-instant}?sslmode=disable"',
      '      DATABASE_URL: "postgresql://${POSTGRES_USER:-sidekick}:${POSTGRES_PASSWORD:-pass}@postgres:5432/${POSTGRES_DB:-sidekick}?sslmode=disable"',
    ],
    ["POSTGRES_DB=instant", "POSTGRES_DB=sidekick"],
    [
      "      S3_BUCKET: ${S3_BUCKET:-instant-bucket}",
      "      S3_BUCKET: ${S3_BUCKET:-sidekick-bucket}",
    ],
    [
      "S3_APP_BACKUPS_BUCKET=instant-backups",
      "S3_APP_BACKUPS_BUCKET=sidekick-backups",
    ],
    [
      "printf '%s\\n' \"$config\" | ssh $SSH_HOST 'docker stack deploy -c - instant'",
      "printf '%s\\n' \"$config\" | ssh $SSH_HOST 'docker stack deploy -c - sidekick'",
    ],
    [
      "  docker stack deploy -c swarm.yml -c swarm.postgres-port.yml instant",
      "  docker stack deploy -c swarm.yml -c swarm.postgres-port.yml sidekick",
    ],
    [
      "`docker service scale instant_server=0`, then name=instant_postgres",
      "`docker service scale sidekick_server=0`, then name=sidekick_postgres",
    ],
  ];
  for (const [before, after] of cases)
    assert.equal(
      norm("self-hosting/docker-compose.yml", `${before}\n`),
      `${after}\n`,
    );
  // Outside self-hosting/ and server/, the stack rules do not run.
  const l = "S3_BUCKET=instant-bucket\n";
  assert.equal(
    normalizeText("client/www/app/docs/self-hosting/aws/page.md", l).text,
    l,
  );
});

test("server text: signing-instant, the uberjar and the ISN expansion", () => {
  // Lines from server/.
  const cases = [
    [
      "              :signing-instant (Instant/now)",
      "              :signing-time (Instant/now)",
    ],
    ["(defn bucketed-signing-instant", "(defn bucketed-signing-time"],
    [
      "  (let [signing-instant (bucketed-signing-instant)",
      "  (let [signing-time (bucketed-signing-time)",
    ],
    [
      "        example-signing-instant (Instant/parse s)",
      "        example-signing-time (Instant/parse s)",
    ],
    [
      "    -cp resources:target/instant-standalone.jar \\",
      "    -cp resources:target/sidekick-standalone.jar \\",
    ],
    [
      '(def uber-file "target/instant-standalone.jar")',
      '(def uber-file "target/sidekick-standalone.jar")',
    ],
    [
      ";; an Instant sequence number (isn), the Instant Sequence Number",
      ";; a sequence number (isn), the Sequence Number",
    ],
  ];
  for (const f of ["server/src/instant/a.clj", "server/Dockerfile.self-hosted"])
    for (const [from, to] of cases)
      assert.equal(norm(f, `${from}\n`), `${to}\n`, `${f}: ${from}`);
  // The JDK class stays; outside server/ and in migrations nothing changes.
  for (const l of [
    "  start-of-day (.toInstant x)",
    "(defn f ^Instant [^Instant t] (Instant/.toEpochMilli t))",
  ])
    assert.equal(norm("server/src/instant/a.clj", `${l}\n`), `${l}\n`, l);
  const isn = "   * Instant Sequence Number, signing-instant\n";
  assert.equal(norm("client/packages/webhooks/src/index.ts", isn), isn);
  assert.equal(
    normalizeText("server/resources/migrations/9_x.up.sql", isn).text,
    isn,
  );
});

test("server internal names: config app, exceptions, aliases, CEL names", () => {
  // Lines from server/.
  const cases = [
    ["(def instant-config-app-id", "(def sidekick-config-app-id"],
    [
      "       superuser (assoc :instant_config_app_id instant-config-app-id)))))",
      "       superuser (assoc :sidekick_config_app_id sidekick-config-app-id)))))",
    ],
    [
      "        instant-config-app (app-model/get-by-id",
      "        sidekick-config-app (app-model/get-by-id",
    ],
    [
      "(defn- instant-ex->bad-request [instant-ex]",
      "(defn- sidekick-ex->bad-request [sidekick-ex]",
    ],
    [
      "        (let [instant-ex (ex/find-instant-exception e)",
      "        (let [sidekick-ex (ex/find-sidekick-exception e)",
    ],
    [
      "        (is (= x (test-util/instant-ex-data (f))))",
      "        (is (= x (test-util/sidekick-ex-data (f))))",
    ],
    [
      "(s/def ::instant-exception (s/keys))",
      "(s/def ::sidekick-exception (s/keys))",
    ],
    [
      "        instant-error (deref (IExecutorService/.submitToMember executor",
      "        sidekick-error (deref (IExecutorService/.submitToMember executor",
    ],
    [
      "   [sidekick.storage.s3 :as instant-s3]",
      "   [sidekick.storage.s3 :as sidekick-s3]",
    ],
    [
      "      (instant-org-members/create! {:org-id (:id org)",
      "      (sidekick-org-members/create! {:org-id (:id org)",
    ],
    [
      "(deftype DataKey [data-key instant-attr]",
      "(deftype DataKey [data-key checked-attr]",
    ],
    ["      attr (.instant_attr x)]", "      attr (.checked_attr x)]"],
    [
      '           (b/call "instant_date_eq" left (normalize-date-literal! v-data))',
      '           (b/call "sidekick_date_eq" left (normalize-date-literal! v-data))',
    ],
    ['      "_instant_date_eq_dyn_int"', '      "_sidekick_date_eq_dyn_int"'],
    [
      "(def ^:private ^CelFunctionDecl instant-date-eq-fn-decl",
      "(def ^:private ^CelFunctionDecl sidekick-date-eq-fn-decl",
    ],
  ];
  for (const [from, to] of cases)
    assert.equal(
      norm("server/src/sidekick/a.clj", `${from}\n`),
      `${to}\n`,
      from,
    );
  // The dashboard reads the same key.
  assert.equal(
    norm(
      "client/www/pages/intern/deployment-settings.tsx",
      "    (app) => app.id === data.instant_config_app_id,\n",
    ),
    "    (app) => app.id === data.sidekick_config_app_id,\n",
  );
  assert.equal(
    norm("client/www/lib/types.ts", "  instant_config_app_id?: string;\n"),
    "  sidekick_config_app_id?: string;\n",
  );
});

test("the server's own sender verification is under server, on every side", () => {
  const cases = [
    [
      "server/src/sidekick/dash/routes.clj",
      "    (response/ok {:instant {:verified? instant-verified?}",
      "    (response/ok {:server {:verified? server-verified?}",
    ],
    [
      "client/www/lib/hooks/useCustomSenderVerification.ts",
      "  instant?: { 'verified?': boolean };",
      "  server?: { 'verified?': boolean };",
    ],
    [
      "client/www/components/dash/auth/Email.tsx",
      "            if (!res?.instant?.['verified?']) {",
      "            if (!res?.server?.['verified?']) {",
    ],
    [
      "client/packages/cli/src/commands/auth/email/verify.ts",
      "    verificationInfo.instant['verified?'] &&",
      "    verificationInfo.server['verified?'] &&",
    ],
    [
      "client/packages/cli/src/lib/email.ts",
      "  instant: Schema.Struct({",
      "  server: Schema.Struct({",
    ],
  ];
  for (const [f, from, to] of cases)
    assert.equal(norm(f, `${from}\n`), `${to}\n`, f);
  // Other properties named instant stay.
  for (const l of [
    "const x = { instant: 1 }; obj.instant.foo",
    "  instant: Schema.Struct({",
  ])
    assert.equal(norm("client/packages/core/src/a.ts", `${l}\n`), `${l}\n`, l);
});

test("server internal names: exact names only, the log prefix and time words stay", () => {
  const f = "server/src/sidekick/a.clj";
  for (const [from, to] of [
    ["(defn- instant-ex->bad-request [instant-ex]", "(defn- sidekick-ex->bad-request [sidekick-ex]"],
    ["(defn handle-instant-exception [e]", "(defn handle-sidekick-exception [e]"],
    [
      "{postmark-id :postmark_id sender-email :email instant-verified? :verification_verified}",
      "{postmark-id :postmark_id sender-email :email server-verified? :verification_verified}",
    ],
    ["(defn instant-verified-sender?", "(defn server-verified-sender?"],
    ['      "_instant_date_eq_dyn_int"', '      "_sidekick_date_eq_dyn_int"'],
    ["(def instant-date-eq-fn-binding", "(def sidekick-date-eq-fn-binding"],
  ])
    assert.equal(norm(f, `${from}\n`), `${to}\n`, from);
  for (const l of [
    // Other names that only contain the words.
    "  :foo-instant-error",
    "  instant-errors instant-exceptions",
    "  instant-date-equal foo_instant_date_eq x_instant_date_eq_dyn_int_y",
    // The JDK class.
    "  ([^Instant now {:keys [expires_at]}]",
  ])
    assert.equal(norm(f, `${l}\n`), `${l}\n`, l);
});

test("server operator-visible names: gRPC, Hazelcast, tracer, log prefix, spans, cookie", () => {
  const f = "server/src/sidekick/a.clj";
  for (const [from, to] of [
    ['      (.setFullMethodName "InstantStreams/Subscribe")', '      (.setFullMethodName "SidekickStreams/Subscribe")'],
    ['      (.setFullMethodName "InstantTesting/Test")', '      (.setFullMethodName "SidekickTesting/Test")'],
    ['    (-> (ServerServiceDefinition/builder "InstantStreams")', '    (-> (ServerServiceDefinition/builder "SidekickStreams")'],
    ["(defn instant-stream-service ^ServerServiceDefinition [store]", "(defn sidekick-stream-service ^ServerServiceDefinition [store]"],
    ["      (.addService (instant-invalidator-service))", "      (.addService (sidekick-invalidator-service))"],
    ['                          :or {instance-name "instant-hz-v3"', '                          :or {instance-name "sidekick-hz-v3"'],
    ['                               cluster-name "instant-server-v2"}}]', '                               cluster-name "sidekick-server-v2"}}]'],
    // A later upstream version comes through.
    ['  cluster-name "instant-server-v3"', '  cluster-name "sidekick-server-v3"'],
    ['    (reset! tracer (.getTracer sdk "instant-server"))))', '    (reset! tracer (.getTracer sdk "sidekick-server"))))'],
    ['     (throw (ex-info (str "[instant-exception] " message)', '     (throw (ex-info (str "[sidekick-exception] " message)'],
    ['  (is (re-find #"\\[instant-exception\\] Record not found" msg))', '  (is (re-find #"\\[sidekick-exception\\] Record not found" msg))'],
    ['  (tracer/record-exception-span! e {:name "instant-ex/bad-request"})', '  (tracer/record-exception-span! e {:name "sidekick-ex/bad-request"})'],
    ['(def cookie-value-prefix "instantdb_")', '(def cookie-value-prefix "sidekick_")'],
    ['    (is (string/starts-with? cookie "__session=instantdb_"))', '    (is (string/starts-with? cookie "__session=sidekick_"))'],
    ["  (let [app-id config/instant-on-instant-app-id", "  (let [app-id config/sidekick-on-sidekick-app-id"],
  ])
    assert.equal(norm(f, `${from}\n`), `${to}\n`, from);
  for (const l of [
    "  instant-servers instant-hz-version",
    "  (str \"instantdb_\" x)",
    "  @instantdb_x",
  ])
    assert.equal(norm(f, `${l}\n`), `${l}\n`, l);
});

test("server leftovers: addresses only in REPL forms, comments, docstrings, tests and sample data", () => {
  const src = "server/src/sidekick/a.clj";
  const repl = [
    "(comment",
    '  (def u (sidekick-user-model/get-by-email {:email "stopa@instantdb.com"}))',
    '  (send! {:from {:email "verify@auth-sg.instantdb.com"}',
    '          :to [{:email "stopa@instantdb.com"}]}))',
    "",
  ].join("\n");
  assert.equal(norm(src, repl), repl.replaceAll("instantdb.com", "example.com"));
  const docAndComment = [
    "(defn ^:private transact!",
    '  "Example: [:add-triple id email \\"stopa@instantdb.com\\"]"',
    "  [x]",
    "  ;; signs in as alex@instantdb.com",
    "  x)",
    "",
  ].join("\n");
  assert.equal(
    norm(src, docAndComment),
    docAndComment.replaceAll("instantdb.com", "example.com"),
  );
  // Live code keeps upstream's address, for the gate and check.mjs.
  const live = [
    "(def ephemeral-creator-email",
    '  "hello+ephemeralapps@instantdb.com")',
    "(defn ping! [m]",
    '  (postmark/send! {:from "Assistant <hello@pm.instantdb.com>"',
    '                  :to "founders@instantdb.com" :html m}))',
    "",
  ].join("\n");
  assert.equal(norm(src, live), live);
  assert.equal(
    norm("server/test/sidekick/a_test.clj", '(def e "stopa@instantdb.com")\n'),
    '(def e "stopa@example.com")\n',
  );
  assert.equal(
    norm(
      "server/test/sidekick/a_test.clj",
      ";; signs in with Apple, relay off: stopa@instantdb.com.\n",
    ),
    ";; signs in with Apple, relay off: stopa@example.com.\n",
  );
  assert.equal(
    norm(
      "server/resources/sample_triples/zeneca.json",
      '  ["2", "users/email", "stopa+magic-code@instantdb.com"],\n',
    ),
    '  ["2", "users/email", "stopa+magic-code@example.com"],\n',
  );
  // The time word: symbols only, not prose or string contents.
  for (const l of [
    ";; Sends the email from an instant user to the app",
    '  "Uses the instant app id as the key"',
    '(comment (def p "expo-instant"))',
  ])
    assert.equal(norm(src, `${l}\n`), `${l}\n`, l);
});

test("server leftovers: addresses, links, the time word and other names", () => {
  // Lines from server/.
  const cases = [
    [
      "   https://github.com/instantdb/instant/pull/869 is fully deployed\"",
      "   upstream pull request #869 is fully deployed\"",
    ],
    [
      "   queries but before it sent their results (instantdb/instant#2932).",
      "   queries but before it sent their results (upstream issue #2932).",
    ],
    [
      '  (.write w (str "#instant \\"" o "\\"")))',
      '  (.write w (str "#sidekick/time \\"" o "\\"")))',
    ],
    [
      "{instant sidekick.util.date/parse-instant}",
      "{sidekick/time sidekick.util.date/parse-time}",
    ],
    [
      "                               :expected :instant})))",
      "                               :expected :date})))",
    ],
    [
      "    (is (= {:instant :instant} (f [:instant])))",
      "    (is (= {:time :time} (f [:time])))",
    ],
    ["            :value-type :instant,", "            :value-type :time,"],
    ["(defn date-str->instant [s]", "(defn date-str->time [s]"],
    [
      "                                    (partial zoned-date-time-str->instant formatter)",
      "                                    (partial zoned-date-time-str->time formatter)",
    ],
    [
      "(defn instant->timestamp ^Timestamp [^Instant time]",
      "(defn time->timestamp ^Timestamp [^Instant time]",
    ],
    [
      "    (proto/timestamp->instant y)",
      "    (proto/timestamp->time y)",
    ],
    ["                        :$gte instant-gte", "                        :$gte time-gte"],
    [
      "(defn instant->amz-date [instant]",
      "(defn time->amz-date [time]",
    ],
    [
      "  (ZonedDateTime/ofInstant instant (ZoneId/of \"UTC\")))",
      "  (ZonedDateTime/ofInstant time (ZoneId/of \"UTC\")))",
    ],
    ["(defn trace-id->instant", "(defn trace-id->time"],
    ["(defn parse-instant [x]", "(defn parse-time [x]"],
    ["(defn- instant-for-bucket", "(defn- time-for-bucket"],
    [
      "(def ^{:tag Instant} pg-epoch-instant (Instant/parse s))",
      "(def ^{:tag Instant} pg-epoch-time (Instant/parse s))",
    ],
    [
      "        start-of-day-instant (.toInstant x)]",
      "        start-of-day-time (.toInstant x)]",
    ],
    [
      "      (if-let [instant (try-parse-date-string parser s)]",
      "      (if-let [time (try-parse-date-string parser s)]",
    ],
    ["        instant", "        time"],
    [
      "    (.putInt buf (.getNano instant))",
      "    (.putInt buf (.getNano time))",
    ],
    [
      "  (let [credits (atom (flags/flag :instant-stream-credits 1024))",
      "  (let [credits (atom (flags/flag :stream-credits 1024))",
    ],
    [
      "(defn subscribe-to-instant-stream [^ManagedChannel channel]",
      "(defn subscribe-to-stream [^ManagedChannel channel]",
    ],
    [
      '  :bucket-name (str "__instant-admin-" type)',
      '  :bucket-name (str "__sidekick-admin-" type)',
    ],
    [
      '  (io/file (System/getProperty "java.io.tmpdir") "instant-restore-uploads"))',
      '  (io/file (System/getProperty "java.io.tmpdir") "sidekick-restore-uploads"))',
    ],
    [
      '      (toString [_this] "InstantLoggingExporter"))))',
      '      (toString [_this] "SidekickLoggingExporter"))))',
    ],
    [
      '  (str "instant-clone-" (subs (str (random-uuid)) 0 12)))',
      '  (str "sidekick-clone-" (subs (str (random-uuid)) 0 12)))',
    ],
    [
      '(.key "instant:purpose") (.key "instant:source-cluster")',
      '(.key "sidekick:purpose") (.key "sidekick:source-cluster")',
    ],
    ['        "instantdb-test-bucket")))', '        "sidekick-test-bucket")))'],
    [
      '        "instantdb-test-app-backups")))',
      '        "sidekick-test-app-backups")))',
    ],
    [
      '          [:add-triple instant-org-eid org-name-aid "InstantDB"]',
      '          [:add-triple sidekick-org-eid org-name-aid "SidekickDB"]',
    ],
  ];
  for (const [from, to] of cases)
    assert.equal(
      norm("server/src/sidekick/a.clj", `${from}\n`),
      `${to}\n`,
      from,
    );
  // Prose, the JDK class, other names and test regexes stay; the local rule
  // runs in Clojure files only.
  for (const l of [
    "   A clone is a separate cluster with copy-on-write storage: near-instant to",
    "  (Instant/.toEpochMilli (:tx-created-at (first batch)))",
    '    (is (not (re-find #"@[\\w.-]*instantdb\\.com" s)))',
    "  (subscribe-to-instant-streams x)",
  ])
    assert.equal(norm("server/src/sidekick/a.clj", `${l}\n`), `${l}\n`, l);
  const prose = '    "came to me in an instant, while the instant [x]"\n';
  assert.equal(norm("server/resources/sample_triples/a.json", prose), prose);
  // Applied migrations keep their text.
  const seed = "    'hello+ephemeralapps@instantdb.com',\n";
  assert.equal(
    normalizeText("server/resources/migrations/62_x.up.sql", seed).text,
    seed,
  );
});

test("OAuth URL parameters: server and client", () => {
  assert.equal(
    norm(
      "server/src/sidekick/runtime/routes.clj",
      '                         :_instant_oauth_redirect "true"})]\n',
    ),
    '                         :_sidekick_oauth_redirect "true"})]\n',
  );
  assert.equal(
    norm(
      "client/packages/core/src/Reactor.js",
      "const OAUTH_REDIRECT_PARAM = '_instant_oauth_redirect';\nconst OAUTH_EXTRA_FIELDS_ID_PARAM = '_instant_extra_fields_id';\n",
    ),
    "const OAUTH_REDIRECT_PARAM = '_sidekick_oauth_redirect';\nconst OAUTH_EXTRA_FIELDS_ID_PARAM = '_sidekick_extra_fields_id';\n",
  );
});

test("SideQL wire keys: refresh-ok computations, server and clients", () => {
  // Clients read the keys as strings; a span name is not a key.
  assert.equal(
    norm(
      "client/packages/core/src/Reactor.js",
      "          const q = x['instaql-query'];\n          const result = x['instaql-result'];\n",
    ),
    "          const q = x['sideql-query'];\n          const result = x['sideql-result'];\n",
  );
  assert.equal(
    norm(
      "client/packages/admin/src/subscribe.ts",
      "            data: msg.computations[0]['instaql-result'],\n",
    ),
    "            data: msg.computations[0]['sideql-result'],\n",
  );
  assert.equal(
    norm(
      "client/packages/core/src/model/instaqlResult.js",
      " * Marshall instaql-result into list of triples. Instaql-result may have\n",
    ),
    " * Marshall sideql-result into list of triples. Sideql-result may have\n",
  );
});

test("SideQL names in server/: every spelling, files, toggle, spans", () => {
  // The refresh-ok computation the server builds and the spam trace that
  // reads it, from upstream's path; the store attributes and locals too.
  const session = "server/src/instant/reactive/session.clj";
  assert.equal(
    norm(
      session,
      [
        "    {:instaql-query query",
        "     :instaql-query-hash forms-hash",
        "     :instaql-result instaql-result",
        "     :instaql-topic? instaql-topic?}))",
        "    (doseq [{:keys [instaql-query instaql-query-hash duration-ms instaql-topic?]} spam]",
        "                                         :instaql-query instaql-query",
        "   {:keys [instaql-query/query instaql-query/return-type",
        "                              :instaql-queries (map :instaql-query/query stale-queries)})]",
        "",
      ].join("\n"),
    ),
    [
      "    {:sideql-query query",
      "     :sideql-query-hash forms-hash",
      "     :sideql-result sideql-result",
      "     :sideql-topic? sideql-topic?}))",
      "    (doseq [{:keys [sideql-query sideql-query-hash duration-ms sideql-topic?]} spam]",
      "                                         :sideql-query sideql-query",
      "   {:keys [sideql-query/query sideql-query/return-type",
      "                              :sideql-queries (map :sideql-query/query stale-queries)})]",
      "",
    ].join("\n"),
  );
  assert.equal(
    norm(
      "server/src/instant/flags_impl.clj",
      "    (doseq [{:keys [instaql-query\n                    instaql-result]}\n",
    ),
    "    (doseq [{:keys [sideql-query\n                    sideql-result]}\n",
  );

  // Namespaces, requires and functions.
  assert.equal(
    norm(
      "server/src/instant/reactive/query.clj",
      "   [instant.db.instaql :as iq]\n   [instant.db.instaql-topic :as iqt]\n   [instant.util.instaql :as instaql-util]\n",
    ),
    "   [sidekick.db.sideql :as iq]\n   [sidekick.db.sideql-topic :as iqt]\n   [sidekick.util.sideql :as sideql-util]\n",
  );
  assert.equal(
    norm(
      "server/src/instant/db/instaql.clj",
      "(ns instant.db.instaql\n  \"Converts our InstaQL object into a list of forms.\"\n",
    ),
    "(ns sidekick.db.sideql\n  \"Converts our SideQL object into a list of forms.\"\n",
  );

  // Span, transaction and trace attribute names.
  for (const [file, line, want] of [
    [
      "server/src/instant/db/instaql.clj",
      '    (tracer/with-span! {:name "instaql/query-nested"\n',
      '    (tracer/with-span! {:name "sideql/query-nested"\n',
    ],
    [
      "server/src/instant/db/instaql_topic.clj",
      '  (-> (CelSource/newBuilder "<instaql-topic>")\n',
      '  (-> (CelSource/newBuilder "<sideql-topic>")\n',
    ],
    [
      "server/src/instant/reactive/query.clj",
      '  (tracer/with-span! {:name "instaql-query-reactive!"\n',
      '  (tracer/with-span! {:name "sideql-query-reactive!"\n',
    ],
    [
      "server/src/instant/reactive/store.clj",
      '        report     (transact! "store/bump-instaql-version!" conn tx)]\n',
      '        report     (transact! "store/bump-sideql-version!" conn tx)]\n',
    ],
    [
      "server/src/instant/util/logging_exporter.clj",
      '           "instaql/preload-entity-maps"\n',
      '           "sideql/preload-entity-maps"\n',
    ],
  ])
    assert.equal(norm(file, line), want);

  // The stored toggle: read under the new name only.
  assert.equal(
    norm(
      "server/src/instant/reactive/query.clj",
      "  (when (flags/toggled? :instaql-topic-compiler true)\n",
    ),
    "  (when (flags/toggled? :sideql-topic-compiler true)\n",
  );

  // The docs link, InstaML and instatx; instaparse is a library.
  assert.equal(
    norm(
      "server/src/instant/util/exception.clj",
      '                         :doc-urls ["https://sidekickdb.co/docs/instaml#batching-transactions"]}\n',
    ),
    '                         :doc-urls ["https://sidekickdb.co/docs/sideml#batching-transactions"]}\n',
  );
  assert.equal(
    norm("server/dev-llm-rules.md", "InstaML, instatx and Instaql\n"),
    "SideML, sidetx and Sideql\n",
  );
  const parser = "   [instaparse.core :as insta]\n";
  assert.equal(norm("server/src/instant/db/cel.clj", parser), parser);

  // The five files, from upstream's paths; other names stay.
  for (const [from, to] of [
    ["server/src/instant/db/instaql.clj", "server/src/sidekick/db/sideql.clj"],
    ["server/src/instant/db/instaql_topic.clj", "server/src/sidekick/db/sideql_topic.clj"],
    ["server/src/instant/util/instaql.clj", "server/src/sidekick/util/sideql.clj"],
    ["server/test/instant/db/instaql_test.clj", "server/test/sidekick/db/sideql_test.clj"],
    ["server/test/instant/db/instaql_topic_test.clj", "server/test/sidekick/db/sideql_topic_test.clj"],
  ]) {
    assert.equal(renamePath(from), to);
    assert.ok(movedFrom(from));
    assert.equal(movedFrom(to), null);
  }
  assert.equal(
    renamePath("server/src/instant/db/cel.clj"),
    "server/src/sidekick/db/cel.clj",
  );
  // An applied migration keeps its file name.
  const migration = `server/resources/migrations/99_${"insta"}ql_x.up.sql`;
  assert.equal(renamePath(migration), migration);
  assert.equal(movedFrom(migration), null);
});

test("SideQL names in server/: the article before the name", () => {
  const w = "insta" + "ql";
  assert.equal(
    norm(
      "server/src/instant/reactive/query.clj",
      `  "Returns the result of an ${w} query while producing book-keeping side\n`,
    ),
    '  "Returns the result of a sideql query while producing book-keeping side\n',
  );
  assert.equal(
    norm("server/src/instant/db/cel.clj", `   ;; An ${w} query, a ${w} op, clean ${w}\n`),
    "   ;; A sideql query, a sideql op, clean sideql\n",
  );
});

test("path rule: migration 58's file names", () => {
  for (const d of ["up", "down"])
    assert.equal(
      renamePath(`server/resources/migrations/58_instant_oauth_provider.${d}.sql`),
      `server/resources/migrations/58_sidekick_oauth_provider.${d}.sql`,
    );
  assert.equal(
    renamePath("server/resources/migrations/57_x.up.sql"),
    "server/resources/migrations/57_x.up.sql",
  );
});

// SideQL rename, step 4: the client tree. The names are spelled in parts so
// this file reads like upstream's side (scripts/upstream/ is exempt from the
// derived-name check either way).
test("SideQL client: exported types, words, modules and docs links", () => {
  const f = "client/packages/react/src/index.ts";
  assert.equal(
    norm(
      f,
      [
        "import { type InstaQLEntity, type InstaQLParams } from '@instantdb/core';",
        "export type { InstaQLResult, InstaQLLifecycleState };",
        "import instaql from './instaql.ts';",
        "import * as instaml from './instaml.ts';",
        "export { txInit } from './instatx.js';",
        "import { extractTriples } from './model/instaqlResult.js';",
        "function opToInstaqlOp(op) {}",
        " * @see https://sidekickdb.co/docs/instaql#select-fields",
        " * @see https://sidekickdb.co/docs/instaml.md",
        "// Run an InstaQL query, write with an InstaML transaction.",
        "",
      ].join("\n"),
    ),
    [
      "import { type SideQLEntity, type SideQLParams } from '@sidekickdb/core';",
      "export type { SideQLResult, SideQLLifecycleState };",
      "import sideql from './sideql.ts';",
      "import * as sideml from './sideml.ts';",
      "export { txInit } from './sidetx.js';",
      "import { extractTriples } from './model/sideqlResult.js';",
      "function opToSideqlOp(op) {}",
      " * @see https://sidekickdb.co/docs/sideql#select-fields",
      " * @see https://sidekickdb.co/docs/sideml.md",
      "// Run a SideQL query, write with a SideML transaction.",
      "",
    ].join("\n"),
  );
  // The dashboard's editor loads the tx builder's type file by name, and
  // the example app of the AI starter's prompt.
  assert.equal(
    norm("client/www/lib/monaco.ts", "    'instatx.d.ts',\n"),
    "    'sidetx.d.ts',\n",
  );
  assert.equal(
    norm(
      "examples/vercel-ai-sdk/src/prompts/system.txt",
      "Build an InstaReddit clone.\n",
    ),
    "Build a SideReddit clone.\n",
  );
  // Ordinary words stay.
  const words = "install the instance; instantiate it, Instagram\n";
  assert.equal(norm("client/packages/core/src/a.ts", words), words);
});

test("SideQL client: only in the paths of steps 4 and 5", () => {
  // Outside them (the server is step 3's), the words stay.
  for (const file of ["client/www/scripts/a.ts", "CONTRIBUTING.md"]) {
    const t = "InstaQLEntity and InstaML\n";
    assert.equal(normalizeText(file, t).text, t, file);
  }
  for (const file of [
    "client/packages/cli/src/index.ts",
    "client/sandbox/react-nextjs/pages/play/convert.tsx",
    "client/www/components/dash/explorer/QueryInspector.tsx",
    "client/www/pages/dino-habits/index.tsx",
    "client/dev-llm-rules.md",
    "examples/vite-react/src/App.tsx",
    "scripts/bench/self-hosted/browser.mjs",
  ]) {
    assert.equal(
      norm(file, "InstaQL query, InstaQLResponse, an `instaql_query`, an instaql op\n"),
      "SideQL query, SideQLResponse, a `sideql_query`, a sideql op\n",
      file,
    );
  }
});

test("SideQL client: a new exported type is reported, not renamed", () => {
  const f = "client/packages/core/src/queryTypes.ts";
  const t = "export type InstaQLSomethingNew<S> = InstaQLResult<S, {}>;\n";
  assert.equal(
    norm(f, t),
    "export type InstaQLSomethingNew<S> = SideQLResult<S, {}>;\n",
  );
  assert.deepEqual(
    scanLeftovers(f, norm(f, t)).map((l) => l.id),
    ["sideql-name"],
  );
  assert.deepEqual(
    scanLeftovers(f, "export type SideQLResult = {};\n"),
    [],
  );
  // Upstream's about page, deleted here, is renamed quietly.
  const about = "client/www/components/about/InstaMLDemo.tsx";
  const demo = "export function InstaMLDemo() { return <InstaMLCode />; }\n";
  assert.equal(
    norm(about, demo),
    "export function SideMLDemo() { return <SideMLCode />; }\n",
  );
  assert.deepEqual(
    scanLeftovers(about, demo).filter((l) => l.id === "sideql-name"),
    [],
  );
  assert.deepEqual(scanLeftovers(about, norm(about, demo)), []);
});

test("SideQL leftovers: a spelling the rules do not rewrite, in any path", () => {
  const ids = (f, t) => scanLeftovers(f, t).map((l) => l.id);
  // Spelled in parts so this file stays readable by the gate's tests.
  const [Ql, Tx, QL] = ["Insta" + "Ql", "Insta" + "Tx", "INSTA" + "QL"];
  for (const t of [`const ${Ql} = 1;\n`, `type ${Tx} = 1;\n`, `// ${QL}\n`]) {
    const f = "client/packages/core/src/a.ts";
    assert.equal(norm(f, t), t, t);
    assert.deepEqual(ids(f, norm(f, t)), ["sideql-spelling"], t);
  }
  // The server's rules run in an excluded directory; what they leave is
  // reported there too.
  const clj = `;; ${QL} query\n`;
  assert.deepEqual(
    ids("server/src/instant/db/a.clj", norm("server/src/instant/db/a.clj", clj)),
    ["sideql-spelling"],
  );
  // A file outside the rules' paths.
  const any = `see ${"insta"}ql\n`;
  assert.deepEqual(ids("self-hosting/README.md", any), ["sideql-spelling"]);
  // Not in an applied migration, not in the files that name upstream's
  // spellings on purpose; instaparse and ordinary words are not names.
  assert.deepEqual(ids("server/resources/migrations/1_a.up.sql", any), []);
  assert.deepEqual(ids("UPSTREAM.md", any), []);
  assert.deepEqual(ids("scripts/upstream/x.mjs", any), []);
  assert.deepEqual(
    ids("client/packages/core/src/a.ts", "instaparse install instance Instagram\n"),
    [],
  );
});

test("SideQL client: core's modules and tests move", () => {
  for (const [from, to] of [
    ["src/instaql.ts", "src/sideql.ts"],
    ["src/instaml.ts", "src/sideml.ts"],
    ["src/instatx.ts", "src/sidetx.ts"],
    ["src/model/instaqlResult.js", "src/model/sideqlResult.js"],
    ["__tests__/src/instaql.test.ts", "__tests__/src/sideql.test.ts"],
    ["__tests__/src/instaql.bench.ts", "__tests__/src/sideql.bench.ts"],
    [
      "__tests__/src/instaqlInference.test.ts",
      "__tests__/src/sideqlInference.test.ts",
    ],
    ["__tests__/src/instaml.test.ts", "__tests__/src/sideml.test.ts"],
  ]) {
    const old = `client/packages/core/${from}`;
    assert.equal(renamePath(old), `client/packages/core/${to}`);
    assert.ok(movedFrom(old), old);
    assert.equal(renamePath(`client/packages/core/${to}`), `client/packages/core/${to}`);
  }
});

// SideQL rename, step 5: the docs pages, their links and images.
test("SideQL docs: the pages and images move", () => {
  const [ql, ml] = ["insta" + "ql", "insta" + "ml"];
  for (const [from, to] of [
    [`client/www/app/docs/${ql}/page.md`, "client/www/app/docs/sideql/page.md"],
    [`client/www/app/docs/${ml}/page.md`, "client/www/app/docs/sideml/page.md"],
    [
      `client/www/public/img/docs/${ql}-data-intellisense.png`,
      "client/www/public/img/docs/sideql-data-intellisense.png",
    ],
    [
      `client/www/public/img/docs/${ml}-due-date.png`,
      "client/www/public/img/docs/sideml-due-date.png",
    ],
  ]) {
    assert.equal(renamePath(from), to);
    assert.ok(movedFrom(from), from);
    assert.equal(renamePath(to), to);
    assert.equal(movedFrom(to), null);
  }
  // Other images and pages stay.
  for (const f of [
    "client/www/public/img/docs/devtool-explorer.png",
    "client/www/app/docs/patterns/page.md",
  ])
    assert.equal(renamePath(f), f);
});

test("SideQL docs: words, types and links in the docs, site and README", () => {
  const [QL, ML, ql, ml] = ["Insta" + "QL", "Insta" + "ML", "insta" + "ql", "insta" + "ml"];
  const cases = [
    [
      `client/www/app/docs/${ql}/page.md`,
      `Here's how you can query data with **${QL}.**\nimport { ${QL}Params } from '@sidekickdb/react';\n{% screenshot src="/img/docs/${ql}-data-intellisense.png" /%}\n`,
      "Here's how you can query data with **SideQL.**\nimport { SideQLParams } from '@sidekickdb/react';\n{% screenshot src=\"/img/docs/sideql-data-intellisense.png\" /%}\n",
    ],
    [
      "client/www/app/docs/http-api/page.md",
      `run \`POST /admin/query\` with an ${QL} query:\n[here](/docs/${ql}#select-fields), [tx](/docs/${ml}.md)\n`,
      "run `POST /admin/query` with a SideQL query:\n[here](/docs/sideql#select-fields), [tx](/docs/sideml.md)\n",
    ],
    [
      "client/www/app/product/database/content.tsx",
      `  { key: 'code', label: '${ML}' },\n`,
      "  { key: 'code', label: 'SideML' },\n",
    ],
    [
      "client/www/data/docsNavigation.js",
      `      { title: 'Reading data', href: '/docs/${ql}' },\n`,
      "      { title: 'Reading data', href: '/docs/sideql' },\n",
    ],
    ["client/www/__tests__/a.test.ts", `  '/docs/${ql}.md',\n`, "  '/docs/sideql.md',\n"],
    [
      "README.md",
      `[${QL}](https://sidekickdb.co/docs/${ql})\n`,
      "[SideQL](https://sidekickdb.co/docs/sideql)\n",
    ],
    // An excluded directory gets the moved routes (path references).
    [
      ".github/workflows/a.yml",
      `for p in /docs /docs/${ql} /docs/${ql}.md /docs/${ml}; do\n`,
      "for p in /docs /docs/sideql /docs/sideql.md /docs/sideml; do\n",
    ],
  ];
  for (const [file, before, after] of cases) {
    assert.equal(norm(file, before), after, file);
    assert.equal(norm(file, after), after, file);
  }
});
