// Run with: node --test scripts/upstream/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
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
    "throw new InstantError('Sidekick Signature did not validate', {\n",
  );
  const doc =
    '   e.g: instant-cli, create-instant-app, platform-sdk, dashboard, etc."\n';
  assert.equal(
    norm("server/src/instant/util/posthog.clj", doc),
    '   e.g: sidekick-cli, create-sidekick-app, platform-sdk, dashboard, etc."\n',
  );
  // The docstring rule is for that file only; prose elsewhere in server/
  // is not the wire rules' business.
  assert.equal(norm("server/src/instant/other.clj", doc), doc);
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

test("wire identifiers are renamed in server/, where no other rule runs", () => {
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
      // The other rules do not run in server/.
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
  // Not in excluded paths: the server's instant.config is a namespace.
  const ns = "(ns instant.config)\n";
  assert.equal(normalizeText("server/src/instant/config.clj", ns).text, ns);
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
      "MYINSTANT_X, instant_users and Instant_X stay",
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
      "MYINSTANT_X, instant_users and Instant_X stay",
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
    "server/flags-config/package.json",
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

test("allowlisted lines keep old names", () => {
  const t = "  // https://github.com/instantdb/instant/pull/505 @instantdb/react\n";
  assert.equal(norm("client/packages/cli/src/index.ts", t), t);
  assert.equal(
    norm("client/packages/other/src/a.ts", t),
    "  // https://github.com/instantdb/instant/pull/505 @sidekickdb/react\n",
  );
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

test("guards protect only the internal token, not the rest of the line", () => {
  const f = "client/packages/x/src/a.ts";
  assert.equal(
    norm(
      f,
      "Context.Tag('instant-cli/new/context/a'); import('@instantdb/core');\n",
    ),
    "Context.Tag('instant-cli/new/context/a'); import('@sidekickdb/core');\n",
  );
  // A leftover on a guarded line is still reported.
  const t = "Context.Tag('instant-cli/new/x'); // Use instant-cli here\n";
  assert.equal(norm(f, t), t);
  assert.deepEqual(
    scanLeftovers(f, t).map((l) => l.id),
    ["cli-name"],
  );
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
      "client/www/lib/intern/instant-rules.md",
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
      "    https://sidekickdb.co/docs/instaql`,\n",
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
    ["client/www/app/getadb/README.md", "https://www.instantdb.com/docs/x\n"],
    ["client/www/recipes.ts", "https://www.instantdb.com/docs/x\n"],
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
  // The one allowlisted citation of an upstream pull request.
  assert.deepEqual(
    scanLeftovers(
      "client/packages/cli/src/index.ts",
      "  // https://github.com/instantdb/instant/pull/505\n",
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
