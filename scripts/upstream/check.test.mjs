// Run with: node --test scripts/upstream/*.test.mjs
// Uses temporary copies of the repository's real workflow files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkLlmRules,
  checkMigrationVersions,
  checkPgSettings,
  checkWorkflows,
  hasReleaseGuard,
  isFalse,
  compareVersionsKeys,
  LLM_RULES,
  REMOVED_PATHS,
  REMOVED_SITE_PATHS,
  REMOVED_CONFIG_PATHS,
  upstreamAccountFindings,
  stripeAccountFindings,
  removedPathFindings,
  runChecks,
  scanAddedLines,
  versionsKeys,
} from "./check.mjs";
import { checkServerMinimums } from "../../client/scripts/sidekick-release-npm.mjs";

const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const realDir = path.join(repo, ".github/workflows");

function withWorkflows(mutate, mutateRoot, learned) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-check-"));
  const dir = path.join(root, ".github/workflows");
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(realDir))
    fs.copyFileSync(path.join(realDir, f), path.join(dir, f));
  mutate?.(dir);
  mutateRoot?.(root);
  try {
    return checkWorkflows(root, learned);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// A publish job gated at the base (learned from it), appended to js.yml with
// the given condition.
const GATED_LEARNED = { jobs: { "js.yml": ["publish-x"] }, steps: {} };
function withGatedJob(cond) {
  return withWorkflows(
    (d) =>
      fs.appendFileSync(
        path.join(d, "js.yml"),
        `\n  publish-x:\n    runs-on: ubuntu-latest\n    if: ${cond}\n    steps:\n      - run: npm publish\n`,
      ),
    undefined,
    GATED_LEARNED,
  );
}

function edit(dir, file, from, to) {
  const p = path.join(dir, file);
  const s = fs.readFileSync(p, "utf8");
  assert.ok(s.includes(from), `${file} does not contain ${from}`);
  fs.writeFileSync(p, s.replace(from, to));
}

test("current workflows pass", () => {
  const r = withWorkflows();
  assert.deepEqual(r.failures, []);
});

test("re-enabling a disabled publish job fails", () => {
  assert.deepEqual(
    withGatedJob("false && (github.ref == 'refs/heads/main')").failures,
    [],
  );
  const r = withGatedJob("github.ref == 'refs/heads/main'");
  assert.ok(
    r.failures.some((f) => f.includes('"publish-x" must stay disabled')),
    r.failures.join("\n"),
  );
});

test('"Run tests" without the network-guard env or command fails', () => {
  const r1 = withWorkflows((d) =>
    edit(
      d,
      "js.yml",
      "          SIDEKICK_E2E_API_URI: ''\n",
      "          SIDEKICK_E2E_API_URI: https://api.instantdb.com\n",
    ),
  );
  assert.ok(
    r1.failures.some((f) => f.includes("SIDEKICK_E2E_API_URI")),
    r1.failures.join("\n"),
  );
  const r2 = withWorkflows((d) =>
    edit(d, "js.yml", "          SIDEKICK_NETWORK_GUARD_ALLOW: ''\n", ""),
  );
  assert.ok(
    r2.failures.some((f) => f.includes("SIDEKICK_NETWORK_GUARD_ALLOW")),
    r2.failures.join("\n"),
  );
  const r3 = withWorkflows((d) =>
    edit(
      d,
      "js.yml",
      "        run: pnpm run test --continue\n",
      "        run: pnpm exec turbo run test:ci\n",
    ),
  );
  assert.ok(
    r3.failures.some((f) => f.includes("must run `pnpm run test`")),
    r3.failures.join("\n"),
  );
});

test("client test script must keep the network guard", () => {
  const r = withWorkflows(null, (root) => {
    fs.mkdirSync(path.join(root, "client"));
    fs.writeFileSync(
      path.join(root, "client/package.json"),
      JSON.stringify({
        scripts: {
          test: "turbo run test:ci",
          bench: "node scripts/with-network-guard.mjs turbo run bench:ci",
        },
      }),
    );
  });
  assert.ok(
    r.failures.some((f) => f.includes('script "test"')),
    r.failures.join("\n"),
  );
  assert.ok(!r.failures.some((f) => f.includes('script "bench"')));
});

test("workflow-level secrets, secrets: inherit and `false ||` are caught", () => {
  const a = withWorkflows((d) =>
    edit(
      d,
      "sidekick-checks.yml",
      "jobs:\n",
      "env:\n  NPM_TOKEN: ${{ secrets.NPM_TOKEN }}\n\njobs:\n",
    ),
  );
  assert.ok(
    a.failures.some((f) =>
      f.includes("workflow-level setting uses a repository secret"),
    ),
    a.failures.join("\n"),
  );
  const b = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "js.yml"),
      "\n  call-release:\n    uses: ./.github/workflows/release.yml\n    secrets: inherit\n",
    ),
  );
  assert.ok(
    b.failures.some((f) => f.includes("secrets: inherit")),
    b.failures.join("\n"),
  );
  const c = withGatedJob("false || (github.ref == 'refs/heads/main')");
  assert.ok(
    c.failures.some((f) => f.includes('"publish-x" must stay disabled')),
    c.failures.join("\n"),
  );
});

test("a local action used by an enabled job is scanned", () => {
  const r = withWorkflows(
    (d) =>
      edit(
        d,
        "js.yml",
        "      - name: Build sandbox\n",
        "      - name: Release\n        uses: ./.github/actions/release\n\n      - name: Build sandbox\n",
      ),
    (root) => {
      fs.mkdirSync(path.join(root, ".github/actions/release"), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(root, ".github/actions/release/action.yml"),
        "runs:\n  using: composite\n  steps:\n    - run: npm publish\n      shell: bash\n",
      );
    },
  );
  assert.ok(
    r.failures.some(
      (f) =>
        f.includes("action used by enabled job") &&
        f.includes("publishes packages"),
    ),
    r.failures.join("\n"),
  );
});

test("added lines: hosts by class, Instant emails outside docs and tests, SDK hosts", () => {
  const diff = [
    "+++ b/server/src/sidekick/postmark.clj",
    "@@ -1,0 +10,2 @@",
    '+(def default-from "teams@pm.instantdb.com")',
    "+(def x 1)",
    "+++ b/client/packages/core/src/endpoints.ts",
    "@@ -1,0 +5,1 @@",
    "+const apiURI = 'https://api.instantdb.com';",
    "+++ b/client/packages/core/__tests__/src/a.test.ts",
    "@@ -1,0 +1,1 @@",
    "+lookup('email', 'stopa@instantdb.com')",
    "+++ b/client/www/app/docs/a/page.md",
    "@@ -1,0 +1,1 @@",
    "+See https://www.instantdb.com/docs",
  ].join("\n");
  const r = scanAddedLines(diff);
  assert.deepEqual(r.emails, [
    'server/src/sidekick/postmark.clj:10: (def default-from "teams@pm.instantdb.com")',
  ]);
  assert.equal(r.runtime.length, 1);
  assert.match(r.sdk[0], /endpoints\.ts:5/);
  assert.equal(r["docs-tests"].length, 2);
});

test("added lines: third-party test accounts in the sandbox and examples", () => {
  const diff = [
    "+++ b/client/sandbox/react-nextjs/pages/play/guest.tsx",
    "@@ -1,0 +1,6 @@",
    '+  clientId="123-abc.apps.googleusercontent.com"',
    "+  const key = 'pk_test_Z3Jvd24';",
    "+  apiKey: 'AIzaSyBc5cpDTMYUFjeKSpWIfupYCZXBdFLvVvw',",
    "+  projectId: 'instant-auth-test',",
    "+  clientId: 'com.instantdb.signin.test',",
    "+  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';",
    "+++ b/client/sandbox/react-nextjs/.env.example",
    "@@ -1,0 +1,2 @@",
    "+NEXT_PUBLIC_GOOGLE_CLIENT_ID=",
    "+NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=",
    "+++ b/examples/stripe-credits/README.md",
    "@@ -1,0 +1,1 @@",
    "+Set `VITE_GOOGLE_CLIENT_ID` in .env.",
    "+++ b/client/www/components/a.tsx",
    "@@ -1,0 +1,1 @@",
    "+const id = '123-abc.apps.googleusercontent.com';",
  ].join("\n");
  const r = scanAddedLines(diff);
  assert.deepEqual(
    r.accounts.map((l) => l.split(":").slice(0, 2).join(":")),
    [1, 2, 3, 4, 5].map(
      (n) => `client/sandbox/react-nextjs/pages/play/guest.tsx:${n}`,
    ),
  );
});

test("versions keys: upstream's name or a removed key fails, a new one is reported", () => {
  const before = versionsKeys([
    ["client/packages/react/src/init.ts", "  '@sidekickdb/react': version,\n"],
  ]);
  const same = versionsKeys([
    ["client/packages/react/src/init.ts", "  '@sidekickdb/react': version,\n"],
  ]);
  assert.deepEqual(compareVersionsKeys(before, same), {
    failures: [],
    info: [],
  });
  const upstream = versionsKeys([
    ["client/packages/react/src/init.ts", "  '@instantdb/react': version,\n"],
  ]);
  const r = compareVersionsKeys(before, upstream);
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0], /upstream's name/);
  const removed = compareVersionsKeys(before, versionsKeys([]));
  assert.equal(removed.failures.length, 1);
  assert.match(removed.failures[0], /react\/src\/init\.ts: @sidekickdb\/react versions key is gone/);
  const grown = versionsKeys([
    ["client/packages/react/src/init.ts", "  '@sidekickdb/react': version,\n"],
    ["client/packages/newfw/src/a.ts", "  '@sidekickdb/newfw': pkg.version,\n"],
  ]);
  const g = compareVersionsKeys(before, grown);
  assert.deepEqual(g.failures, []);
  assert.deepEqual(g.info, [
    "new versions key client/packages/newfw/src/a.ts: @sidekickdb/newfw",
  ]);
  // The rename itself: base under upstream's name, tree under SidekickDB's.
  assert.deepEqual(compareVersionsKeys(upstream, before).failures, []);
  // A file SidekickDB moved keeps its keys at the new path.
  const moved = compareVersionsKeys(
    versionsKeys([
      ["client/packages/vue/src/InstantVueDatabase.ts", "  '@sidekickdb/vue': version,\n"],
    ]),
    versionsKeys([
      ["client/packages/vue/src/SidekickVueDatabase.ts", "  '@sidekickdb/vue': version,\n"],
    ]),
  );
  assert.deepEqual(moved, { failures: [], info: [] });
});

test("a new enabled job that publishes fails; gated it passes", () => {
  const job = (cond) => `
  publish-canary:
    runs-on: ubuntu-latest
    if: ${cond}
    permissions:
      id-token: write
    steps:
      - run: pnpm publish -r --tag canary
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
`;
  const bad = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "js.yml"),
      job("github.ref == 'refs/heads/main'"),
    ),
  );
  assert.ok(
    bad.failures.some((f) => f.includes('"publish-canary" publishes packages')),
    bad.failures.join("\n"),
  );
  assert.ok(
    bad.failures.some((f) =>
      f.includes('"publish-canary" uses a repository secret'),
    ),
  );
  const ok = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "js.yml"),
      job("false && (github.ref == 'refs/heads/main')"),
    ),
  );
  assert.deepEqual(ok.failures, []);
});

test("a publish-only workflow regaining a push trigger fails", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-check-"));
  try {
    const dir = path.join(root, ".github/workflows");
    fs.mkdirSync(dir, { recursive: true });
    const wf = (on) =>
      `name: x\non:\n${on}\njobs:\n  build:\n    if: false\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`;
    const opts = { dispatchOnly: ["publish-x.yml"] };
    fs.writeFileSync(path.join(dir, "publish-x.yml"), wf("  workflow_dispatch:"));
    assert.deepEqual(checkWorkflows(root, undefined, opts).failures, []);
    fs.writeFileSync(
      path.join(dir, "publish-x.yml"),
      wf("  workflow_dispatch:\n  push:\n    branches: [main]"),
    );
    const r = checkWorkflows(root, undefined, opts);
    assert.ok(
      r.failures.some((f) =>
        f.includes("triggers besides workflow_dispatch: push"),
      ),
      r.failures.join("\n"),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("Instant's deleted workflows, jobs, steps and action fail if a sync brings them back", () => {
  const job = (name) =>
    `\n  ${name}:\n    if: false\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`;
  const r = withWorkflows(
    (d) => {
      fs.writeFileSync(
        path.join(d, "sync-instant-skills.yml"),
        "name: s\non:\n  workflow_dispatch:\njobs:\n  sync:\n    if: false\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n",
      );
      fs.appendFileSync(path.join(d, "js.yml"), job("vercel-preview"));
      fs.appendFileSync(path.join(d, "clojure.yml"), job("publish-eb"));
      edit(
        d,
        "clojure.yml",
        "    - name: Install Clojure dependencies\n      working-directory: server\n      run: clojure -P\n",
        "    - name: Get timings\n      run: echo hi\n\n    - name: Install Clojure dependencies\n      working-directory: server\n      run: clojure -P\n",
      );
    },
    (root) => {
      const a = path.join(root, ".github/actions/elastic-beanstalk");
      fs.mkdirSync(a, { recursive: true });
      fs.writeFileSync(path.join(a, "action.yml"), "name: eb\n");
    },
  );
  for (const want of [
    ".github/workflows/sync-instant-skills.yml: deleted from SidekickDB",
    'job "vercel-preview" is deleted from SidekickDB',
    'job "publish-eb" is deleted from SidekickDB',
    'step "Get timings" in job "clj-check" is deleted from SidekickDB',
    ".github/actions/elastic-beanstalk: deleted from SidekickDB",
  ])
    assert.ok(
      r.failures.some((f) => f.includes(want)),
      `${want}\n${r.failures.join("\n")}`,
    );
});

test("files of upstream's deleted hosting fail if a sync brings them back", () => {
  assert.deepEqual(
    removedPathFindings([
      "server/.platform/hooks/new.sh",
      "server/infra/new.yaml",
      "server/refinery/new.yaml",
      "client/fly.toml",
      "server/Dockerfile",
      "server/Dockerfile.self-hosted",
      "server/infrastructure.md",
      "client/fly.toml.example",
      "server/src/instant/core.clj",
      "server/src/sidekick/dash/get_a_db.clj",
      "server/src/sidekick/dash/routes.clj",
    ]).map((f) => f.split(":")[0]),
    [
      "server/.platform/hooks/new.sh",
      "server/infra/new.yaml",
      "server/refinery/new.yaml",
      "client/fly.toml",
      "server/Dockerfile",
      "server/src/sidekick/dash/get_a_db.clj",
    ],
  );
  // None of them is in the tree now.
  const tracked = spawnSync("git", ["ls-files"], { cwd: repo, encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean);
  assert.deepEqual(removedPathFindings(tracked), []);
  for (const r of [...REMOVED_PATHS, ...REMOVED_SITE_PATHS, ...REMOVED_CONFIG_PATHS])
    assert.ok(!fs.existsSync(path.join(repo, r)), r);
  assert.match(
    removedPathFindings(["client/www/app/getadb/new/page.tsx"])[0],
    /deleted from SidekickDB/,
  );
});

test("upstream's AWS account and KMS key URLs in added server lines fail", () => {
  const diff = [
    "diff --git a/server/src/sidekick/config.clj b/server/src/sidekick/config.clj",
    "+++ b/server/src/sidekick/config.clj",
    "@@ -10,0 +11,3 @@",
    '+(def bucket "eb-logs-597134865416")',
    "+(def ok 1)",
    `+(def ping "<@${"149718000281" + "452545"}>")`,
    "diff --git a/server/resources/config/x.edn b/server/resources/config/x.edn",
    "+++ b/server/resources/config/x.edn",
    "@@ -0,0 +1 @@",
    '+{:aead-keyset {:kms-key-url "aws-kms://arn:aws:kms:us-east-1:1:key/x"}}',
    "diff --git a/client/www/a.md b/client/www/a.md",
    "+++ b/client/www/a.md",
    "@@ -0,0 +1 @@",
    "+597134865416",
  ].join("\n");
  assert.deepEqual(
    upstreamAccountFindings(diff).map((f) => f.split(":").slice(0, 2).join(":")),
    [
      "server/src/sidekick/config.clj:11",
      "server/src/sidekick/config.clj:13",
      "server/resources/config/x.edn:1",
    ],
  );
  assert.deepEqual(
    removedPathFindings(["server/resources/config/prod.edn"]).length,
    1,
  );
  assert.deepEqual(removedPathFindings(["server/resources/config/test.edn"]), []);
});

test("a Stripe price id, publishable key or coupon id in added server or dashboard lines fails", () => {
  const diff = [
    "diff --git a/server/src/sidekick/config.clj b/server/src/sidekick/config.clj",
    "+++ b/server/src/sidekick/config.clj",
    "@@ -10,0 +11,4 @@",
    '+(def pro-price "price_1AbCdEfGh")',
    '+(def startup-price (:startup-price-id (stripe-settings)))',
    '+   "the id of the monthly Pro price, charged per app (price_...)"',
    '+  (setCoupon "abc123")',
    "diff --git a/client/www/lib/config.ts b/client/www/lib/config.ts",
    "+++ b/client/www/lib/config.ts",
    "@@ -3,0 +4,2 @@",
    "+const stripeKey = 'pk_live_51abc';",
    "+const other = 'pk_test_51abc';",
    "diff --git a/server/test/sidekick/billing_test.clj b/server/test/sidekick/billing_test.clj",
    "+++ b/server/test/sidekick/billing_test.clj",
    "@@ -0,0 +1 @@",
    '+(def price "price_1AbCdEfGh")',
    "diff --git a/examples/stripe-one-off/README.md b/examples/stripe-one-off/README.md",
    "+++ b/examples/stripe-one-off/README.md",
    "@@ -0,0 +1 @@",
    "+pk_test_...",
  ].join("\n");
  assert.deepEqual(
    stripeAccountFindings(diff).map((f) => f.split(":").slice(0, 2).join(":")),
    [
      "server/src/sidekick/config.clj:11",
      "server/src/sidekick/config.clj:14",
      "client/www/lib/config.ts:4",
      "client/www/lib/config.ts:5",
    ],
  );
});

test("schedule triggers fail anywhere", () => {
  const r = withWorkflows((d) =>
    edit(
      d,
      "sidekick-checks.yml",
      "on:\n",
      "on:\n  schedule:\n    - cron: '0 3 * * *'\n",
    ),
  );
  assert.ok(
    r.failures.some((f) => f.includes("schedule trigger")),
    r.failures.join("\n"),
  );
});

test("only the starters workflow may keep its schedule, and it stays read-only", () => {
  const file = "sidekick-starters.yml";
  const r0 = withWorkflows();
  assert.deepEqual(r0.failures, []);
  assert.ok(!r0.warnings.some((w) => w.includes(file)), r0.warnings.join("\n"));
  const r1 = withWorkflows((d) =>
    edit(d, file, "  contents: read\n", "  contents: read\n  packages: write\n"),
  );
  assert.ok(
    r1.failures.some((f) => f.includes(file) && f.includes("write permission")),
    r1.failures.join("\n"),
  );
  const r2 = withWorkflows((d) =>
    fs.copyFileSync(path.join(d, file), path.join(d, "sidekick-other.yml")),
  );
  assert.ok(
    r2.failures.some((f) => f.includes("sidekick-other.yml") && f.includes("schedule trigger")),
    r2.failures.join("\n"),
  );
});

test("jobs disabled at the base must stay disabled", () => {
  const learned = { jobs: { "sidekick-checks.yml": ["checks"] }, steps: {} };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-check-"));
  try {
    fs.mkdirSync(path.join(root, ".github/workflows"), { recursive: true });
    fs.copyFileSync(
      path.join(realDir, "sidekick-checks.yml"),
      path.join(root, ".github/workflows/sidekick-checks.yml"),
    );
    const r = checkWorkflows(root, learned);
    assert.ok(
      r.failures.some((f) => f.includes('job "checks" must stay disabled')),
      r.failures.join("\n"),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an enabled step that calls an Instant host fails", () => {
  const r = withWorkflows((d) =>
    edit(
      d,
      "js.yml",
      "      - name: Build sandbox\n",
      "      - name: Upload timings\n        run: curl -X POST https://api.instantdb.com/admin/transact\n\n      - name: Build sandbox\n",
    ),
  );
  assert.ok(
    r.failures.some((f) => f.includes("contacts an Instant-owned host")),
    r.failures.join("\n"),
  );
});

test("isFalse accepts only conditions that are always false", () => {
  for (const c of [
    "false",
    "(false)",
    "false && (github.ref == 'refs/heads/main')",
    "(false) && x",
    "${{ false }}",
    "${{ false && fromJSON(steps.detect_changes.outputs.result) }}",
    "false && (a || b)",
  ]) {
    assert.equal(isFalse(c), true, c);
  }
  for (const c of [
    "(false) || always()",
    "${{ false }} || true",
    "${{ false && x }} || true",
    "false || x",
    "false && x || y",
    "(false && x) || y",
    "${{ false || x }}",
    "x && false",
    "true",
    null,
  ]) {
    assert.equal(isFalse(c), false, String(c));
  }
});

test("a publish job re-enabled with `(false) ||` or `${{ false }} ||` fails", () => {
  for (const after of ["(false) || always()", "${{ false }} || true"]) {
    const r = withGatedJob(after);
    assert.ok(
      r.failures.some((f) => f.includes('"publish-x" must stay disabled')),
      `${after}\n${r.failures.join("\n")}`,
    );
  }
});

test("any write permission or write-all in an enabled job or at workflow level fails", () => {
  const top = withWorkflows((d) =>
    edit(d, "js.yml", "jobs:\n", "permissions: write-all\n\njobs:\n"),
  );
  assert.ok(
    top.failures.some((f) => f.includes("workflow-level setting asks for every write permission (write-all)")),
    top.failures.join("\n"),
  );
  assert.equal(top.failures.length, 1, top.failures.join("\n"));
  for (const scope of ["actions", "pull-requests", "deployments", "pages", "attestations", "statuses", "issues"]) {
    const r = withWorkflows((d) =>
      fs.appendFileSync(
        path.join(d, "sidekick-checks.yml"),
        `\n  cache-warm:\n    runs-on: ubuntu-latest\n    permissions:\n      ${scope}: write\n    steps:\n      - run: echo hi\n`,
      ),
    );
    assert.ok(
      r.failures.some((f) => f.includes('enabled job "cache-warm" asks for a write permission')),
      `${scope}\n${r.failures.join("\n")}`,
    );
  }
  const quoted = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "sidekick-checks.yml"),
      "\n  q:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: 'write'\n    steps:\n      - run: echo hi\n",
    ),
  );
  assert.ok(quoted.failures.some((f) => f.includes('"q" asks for a write permission')), quoted.failures.join("\n"));
});

// SidekickDB release workflows (RELEASING.md).
const NPM = "sidekick-release-npm.yml";
const IMAGES = "sidekick-release-images.yml";
const GUARD =
  "    if: github.repository == 'SidekickDB/sidekick' && github.ref == 'refs/heads/main'\n";

function failsWith(r, ...needles) {
  for (const n of needles)
    assert.ok(
      r.failures.some((f) => f.includes(n)),
      `expected a failure containing ${JSON.stringify(n)}, got:\n${r.failures.join("\n")}`,
    );
}

test("release workflows keep their rights only while their shape holds", () => {
  failsWith(
    withWorkflows((d) => edit(d, NPM, "    environment: npm-release\n", "")),
    'must use `environment: npm-release`',
    "id-token: write (OIDC publishing/deploys)",
    "runs the SidekickDB npm release script",
  );
  failsWith(
    withWorkflows((d) =>
      edit(d, NPM, "on:\n  workflow_dispatch:\n", "on:\n  push:\n  workflow_dispatch:\n"),
    ),
    "workflow_dispatch only, found: push, workflow_dispatch",
  );
  failsWith(
    withWorkflows((d) => edit(d, IMAGES, "permissions: {}\n", "")),
    "must set `permissions: {}`",
    'enabled job "build" pushes images',
  );
  failsWith(
    withWorkflows((d) =>
      edit(d, IMAGES, "    environment: image-release\n", "    environment: npm-release\n"),
    ),
    "must use `environment: image-release`, found npm-release",
  );
  failsWith(
    withWorkflows((d) =>
      edit(d, NPM, GUARD, GUARD.replace("refs/heads/main'", "refs/heads/main' || true")),
    ),
    'release job "build" must be guarded',
  );
  // The build job must never hold the publish credential.
  failsWith(
    withWorkflows((d) =>
      edit(d, NPM, "    permissions:\n      contents: read\n    steps:\n      - name: Checkout\n",
        "    permissions:\n      contents: read\n      id-token: write\n    steps:\n      - name: Checkout\n"),
    ),
    'release job "build" must use `environment: npm-release`, found (none)',
    'enabled job "build" id-token: write',
  );
  // Moving the environment off the publish job drops its rights.
  failsWith(
    withWorkflows((d) => {
      edit(d, NPM, "    environment: npm-release\n", "");
      edit(d, NPM, "    timeout-minutes: 45\n", "    timeout-minutes: 45\n    environment: npm-release\n");
    }),
    'release job "publish" must use `environment: npm-release`, found (none)',
    'enabled job "publish" id-token: write',
  );
});

test("the image release keeps its version tag checks before building and publishing", () => {
  const BUILD_CHECK =
    "      - name: Check version input\n        env:\n          VERSION: ${{ inputs.version }}\n          MOVE_VERSION_TAG: ${{ inputs.move_version_tag }}\n        run: node scripts/release/check-version-tag.mjs server dashboard\n\n";
  const MANIFEST_CHECK =
    "      - name: Check version tag\n        if: matrix.versioned\n        env:\n          VERSION: ${{ inputs.version }}\n          MOVE_VERSION_TAG: ${{ inputs.move_version_tag }}\n          PUBLISH_SHA: ${{ github.sha }}\n          IMAGE: ${{ matrix.image }}\n        run: node scripts/release/check-version-tag.mjs \"$IMAGE\"\n\n";
  failsWith(
    withWorkflows((d) => edit(d, IMAGES, BUILD_CHECK, "")),
    'release job "build" must have a step matching',
    'enabled job "build" pushes images',
  );
  // Moved after the build: still too late.
  failsWith(
    withWorkflows((d) => {
      edit(d, IMAGES, BUILD_CHECK, "");
      edit(d, IMAGES, "\n  manifest:\n", `\n${BUILD_CHECK.trimEnd()}\n\n  manifest:\n`);
    }),
    'release job "build" must have a step matching',
  );
  failsWith(
    withWorkflows((d) => edit(d, IMAGES, MANIFEST_CHECK, "")),
    'release job "manifest" must have a step matching',
  );
  // Switched off, run only sometimes, or allowed to fail: does not count.
  for (const [check, job] of [
    [BUILD_CHECK, "build"],
    [MANIFEST_CHECK, "manifest"],
  ])
    for (const line of [
      "        if: false\n",
      "        if: 'false'\n",
      '        if: "false"\n',
      "        if: github.event_name == 'push'\n",
      "        continue-on-error: true\n",
    ]) {
      const head = check.slice(0, check.indexOf("\n") + 1);
      const off =
        line.includes("if:") && check.includes("        if: ")
          ? check.replace(/        if: .*\n/, line)
          : check.replace(head, head + line);
      failsWith(
        withWorkflows((d) => edit(d, IMAGES, check, off)),
        `release job "${job}" must have a step matching`,
      );
    }
  // A run line that ignores the check's exit status does not count.
  failsWith(
    withWorkflows((d) =>
      edit(d, IMAGES, "check-version-tag.mjs server dashboard\n", "check-version-tag.mjs server dashboard || true\n"),
    ),
    'release job "build" must have a step matching',
  );
  // Moved after the publish step (the last step of the file).
  failsWith(
    withWorkflows((d) => {
      edit(d, IMAGES, MANIFEST_CHECK, "");
      fs.appendFileSync(path.join(d, IMAGES), `\n${MANIFEST_CHECK.trimEnd()}\n`);
    }),
    'release job "manifest" must have a step matching',
  );
});

test("a release workflow still may not use secrets or other write rights", () => {
  failsWith(
    withWorkflows((d) =>
      edit(d, NPM, "          DRY_RUN: ${{ inputs.dry_run }}\n",
        "          DRY_RUN: ${{ inputs.dry_run }}\n          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}\n"),
    ),
    'enabled job "publish" uses a repository secret',
  );
  failsWith(
    withWorkflows((d) => edit(d, NPM, "      contents: read\n", "      contents: write\n")),
    'enabled job "build" asks for a write permission: contents: write',
  );
  failsWith(
    withWorkflows((d) =>
      edit(d, NPM, "      contents: read\n      id-token: write\n", "      contents: write\n      id-token: write\n"),
    ),
    'enabled job "publish" asks for a write permission: contents: write',
  );
  // An image push right is not a publish right in the npm workflow.
  failsWith(
    withWorkflows((d) =>
      edit(d, NPM, "      contents: read\n      id-token: write\n", "      contents: read\n      id-token: write\n      packages: write\n"),
    ),
    'enabled job "publish" asks for a write permission: packages: write',
  );
});

test("the npm release script may run only from its release workflow", () => {
  const r = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "sidekick-checks.yml"),
      `
  sneaky:
    runs-on: ubuntu-latest
    steps:
      - run: node scripts/sidekick-release-npm.mjs publish --tag latest
`,
    ),
  );
  failsWith(r, 'enabled job "sneaky" runs the SidekickDB npm release script');
  const plan = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "sidekick-checks.yml"),
      `
  plan:
    runs-on: ubuntu-latest
    steps:
      - run: node scripts/sidekick-release-npm.mjs plan
`,
    ),
  );
  assert.deepEqual(plan.failures, []);
});

test("hasReleaseGuard needs both guards as top-level && terms", () => {
  const g = "github.repository == 'SidekickDB/sidekick' && github.ref == 'refs/heads/main'";
  assert.equal(hasReleaseGuard(g), true);
  assert.equal(hasReleaseGuard(`\${{ ${g} }}`), true);
  assert.equal(hasReleaseGuard(`(${g}) && inputs.push`), true);
  assert.equal(hasReleaseGuard(`${g} && inputs.push`), true);
  assert.equal(hasReleaseGuard("github.repository == 'SidekickDB/sidekick'"), false);
  assert.equal(hasReleaseGuard(`${g} || true`), false);
  assert.equal(hasReleaseGuard(`(${g}) || always()`), false);
  assert.equal(hasReleaseGuard(`\${{ ${g} }} || true`), false);
  assert.equal(hasReleaseGuard(null), false);
});

test("push: ${{ ... }} counts as an image push outside the release workflow", () => {
  const r = withWorkflows((d) =>
    fs.appendFileSync(
      path.join(d, "sidekick-checks.yml"),
      `
  images:
    runs-on: ubuntu-latest
    steps:
      - uses: docker/build-push-action@v6
        with:
          push: \${{ github.event_name == 'push' }}
`,
    ),
  );
  failsWith(r, 'enabled job "images" pushes images');
});

test("the self-hosted benchmark workflow stays read-only", () => {
  const file = "sidekick-self-hosted-bench.yml";
  const r0 = withWorkflows();
  assert.ok(
    !r0.warnings.some((w) => w.includes(file)),
    r0.warnings.join("\n"),
  );
  const r1 = withWorkflows((d) =>
    edit(d, file, "  contents: read\n", "  contents: read\n  packages: write\n"),
  );
  assert.ok(
    r1.failures.some(
      (f) => f.includes(file) && f.includes("write permission"),
    ),
    r1.failures.join("\n"),
  );
  const r2 = withWorkflows((d) =>
    edit(
      d,
      file,
      "  workflow_dispatch:\n",
      "  schedule:\n    - cron: '0 3 * * *'\n  workflow_dispatch:\n",
    ),
  );
  assert.ok(
    r2.failures.some((f) => f.includes(file) && f.includes("schedule")),
    r2.failures.join("\n"),
  );
});

test("the self-hosting compose check workflow stays read-only", () => {
  const file = "sidekick-self-hosting-check.yml";
  const r0 = withWorkflows();
  assert.deepEqual(r0.failures, []);
  assert.ok(
    !r0.warnings.some((w) => w.includes(file)),
    r0.warnings.join("\n"),
  );
  const r1 = withWorkflows((d) =>
    edit(d, file, "  contents: read\n", "  contents: write\n"),
  );
  assert.ok(
    r1.failures.some(
      (f) => f.includes(file) && f.includes("write permission"),
    ),
    r1.failures.join("\n"),
  );
});

test("the two-node smoke workflow stays read-only and does not push", () => {
  const file = "sidekick-two-node-smoke.yml";
  const r0 = withWorkflows();
  assert.deepEqual(r0.failures, []);
  assert.ok(
    !r0.warnings.some((w) => w.includes(file)),
    r0.warnings.join("\n"),
  );
  const r1 = withWorkflows((d) =>
    edit(d, file, "  contents: read\n", "  contents: read\n  packages: write\n"),
  );
  assert.ok(
    r1.failures.some(
      (f) => f.includes(file) && f.includes("write permission"),
    ),
    r1.failures.join("\n"),
  );
  const r2 = withWorkflows((d) =>
    edit(d, file, "          push: false\n", "          push: true\n"),
  );
  assert.ok(
    r2.failures.some((f) => f.includes(file) && f.includes("pushes images")),
    r2.failures.join("\n"),
  );
});

test("the server build cache workflow stays read-only, unscheduled and does not push", () => {
  const file = "sidekick-server-cache.yml";
  const r0 = withWorkflows();
  assert.deepEqual(r0.failures, []);
  assert.ok(
    !r0.warnings.some((w) => w.includes(file)),
    r0.warnings.join("\n"),
  );
  const r1 = withWorkflows((d) =>
    edit(d, file, "  contents: read\n", "  contents: read\n  packages: write\n"),
  );
  assert.ok(
    r1.failures.some(
      (f) => f.includes(file) && f.includes("write permission"),
    ),
    r1.failures.join("\n"),
  );
  const r2 = withWorkflows((d) =>
    edit(d, file, "          push: false\n", "          push: true\n"),
  );
  assert.ok(
    r2.failures.some((f) => f.includes(file) && f.includes("pushes images")),
    r2.failures.join("\n"),
  );
  const r3 = withWorkflows((d) =>
    edit(
      d,
      file,
      "  workflow_dispatch:\n",
      "  schedule:\n    - cron: '0 3 * * 1'\n  workflow_dispatch:\n",
    ),
  );
  assert.ok(
    r3.failures.some((f) => f.includes(file) && f.includes("schedule")),
    r3.failures.join("\n"),
  );
});

test("the e2e workflow stays read-only and talks to no Instant host", () => {
  const file = "sidekick-e2e.yml";
  const r0 = withWorkflows();
  assert.deepEqual(r0.failures, []);
  assert.ok(
    !r0.warnings.some((w) => w.includes(file)),
    r0.warnings.join("\n"),
  );
  const r1 = withWorkflows((d) =>
    edit(d, file, "  contents: read\n", "  contents: write\n"),
  );
  assert.ok(
    r1.failures.some(
      (f) => f.includes(file) && f.includes("write permission"),
    ),
    r1.failures.join("\n"),
  );
  const r2 = withWorkflows((d) =>
    edit(
      d,
      file,
      "SIDEKICK_E2E_API_URI: http://localhost:8888\n",
      "SIDEKICK_E2E_API_URI: https://api.instantdb.com\n",
    ),
  );
  assert.ok(
    r2.failures.some((f) => f.includes(file) && f.includes("Instant-owned")),
    r2.failures.join("\n"),
  );
  const r3 = withWorkflows((d) =>
    edit(d, file, "          push: false\n", "          push: true\n"),
  );
  assert.ok(
    r3.failures.some((f) => f.includes(file) && f.includes("pushes images")),
    r3.failures.join("\n"),
  );
});

test("the e2e workflow's SIDEKICK_E2E_API_URI must be a localhost URL", () => {
  const file = "sidekick-e2e.yml";
  const localhostOnly = (r) =>
    r.failures.filter((f) => f.includes(file) && f.includes("localhost URL"));
  for (const value of [
    "http://e2e.example.org:8888",
    "https://localhost.example.org",
    "http://localhost:8888/../x",
    "''",
  ]) {
    const r = withWorkflows((d) =>
      edit(
        d,
        file,
        "SIDEKICK_E2E_API_URI: http://localhost:8888\n",
        `SIDEKICK_E2E_API_URI: ${value}\n`,
      ),
    );
    assert.equal(localhostOnly(r).length, 1, `${value}: ${r.failures.join("\n")}`);
  }
  const inRun = withWorkflows((d) =>
    edit(
      d,
      file,
      "          dc pull --quiet",
      "          SIDEKICK_E2E_API_URI=http://10.0.0.5:8888 true\n          dc pull --quiet",
    ),
  );
  assert.equal(localhostOnly(inRun).length, 1, inRun.failures.join("\n"));
  const loopback = withWorkflows((d) =>
    edit(
      d,
      file,
      "SIDEKICK_E2E_API_URI: http://localhost:8888\n",
      "SIDEKICK_E2E_API_URI: 'http://127.0.0.1:8888'\n",
    ),
  );
  assert.deepEqual(loopback.failures, []);
});

function withServerMinimums({ version, session, routes }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-minimums-"));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  write("client/packages/version/src/version.ts", `const version = '${version}';\n`);
  write("server/src/sidekick/reactive/session.clj", session);
  write("server/src/sidekick/dash/routes.clj", routes);
  try {
    return checkServerMinimums(root);
  } catch (e) {
    return [e.message];
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("the version must be above every server version minimum", () => {
  const session =
    '(def patch-presence-min-version\n  (semver/parse "v0.17.5"))\n' +
    '(def batch-messages-min-version\n  (semver/parse "0.22.75"))\n';
  const routes = '(def cli-min-version (semver/parse "v0.19.0"))\n';
  assert.deepEqual(withServerMinimums({ version: "v2.0.0", session, routes }), []);

  const raised = withServerMinimums({
    version: "v2.0.0",
    session: session.replace('"0.22.75"', '"2.0.0"'),
    routes: routes.replace("v0.19.0", "v2.1.3"),
  });
  assert.equal(raised.length, 2, raised.join("\n"));
  assert.ok(
    raised[0].startsWith('server/src/sidekick/reactive/session.clj:4 batch-messages-min-version "2.0.0": '),
    raised[0],
  );
  assert.ok(raised[0].includes("version.ts (v2.0.0) must be above every server version minimum"), raised[0]);
  assert.ok(raised[1].startsWith('server/src/sidekick/dash/routes.clj:1 cli-min-version "v2.1.3": '), raised[1]);
  // Equal is not above, also for a -dev minimum (the server ranks -dev higher).
  assert.equal(
    withServerMinimums({ version: "v2.0.0", session: session.replace('"0.22.75"', '"2.0.0-dev"'), routes }).length,
    1,
  );
});

test("every version literal counts as a minimum, whatever its form or name", () => {
  const session = '(def patch-presence-min-version\n  (semver/parse "v0.17.5"))\n';
  const routes = '(def cli-min-version (semver/parse "v0.19.0"))\n';
  // Each case adds one minimum above v2.0.0 that must be reported, named by
  // its enclosing def when there is one, by file and line otherwise.
  for (const [added, name] of [
    ['(def ^:private private-min-version (semver/parse "9.0.0"))', "private-min-version"],
    ['(def ^:private ^:dynamic two-min-version (semver/parse "9.0.0"))', "two-min-version"],
    ['(def ^{:private true} map-min-version\n  (semver/parse "v9.0.0"))', "map-min-version"],
    ['(defonce once-min-version (semver/parse "9.0.0"))', "once-min-version"],
    ['(def doc-min-version\n  "Docstring."\n  (semver/parse "9.0.0"))', "doc-min-version"],
    // A strict-only form and a loose-only form must not cancel out.
    [
      '(def ^{:doc "(x)"} a-min-version (semver/parse "1.0.0"))\n(def b-min-version-v2 (semver/parse "99.0.0"))',
      "b-min-version-v2",
    ],
    ['(def min-x-version (semver/parse "9.0.0"))', "min-x-version"],
    ['(def x-minimum-version (semver/parse "9.0.0"))', "x-minimum-version"],
    ['(def X-MIN-VERSION (semver/parse "9.0.0"))', "X-MIN-VERSION"],
    ['(def ^{:doc "a } inside"} y-min-version (semver/parse "9.0.0"))', "y-min-version"],
    ['(def new-min-version "9.0.0")', "new-min-version"],
    ['(defn f [v]\n  (pos? (semver/compare-semver v (semver/parse "9.0.0"))))', "f"],
    ['(defn g [v]\n  (pos? (semver/compare-semver v "9.0.0")))', "g"],
    ['(let [m (semver/parse "9.0.0")] m)', null],
  ]) {
    const r = withServerMinimums({ version: "v2.0.0", session: session + added + "\n", routes });
    assert.equal(r.length, 1, `${added}\n${r.join("\n")}`);
    const named = name ? ` ${name}` : "";
    assert.match(
      r[0],
      new RegExp(`^server/src/sidekick/reactive/session\\.clj:\\d+${named} "v?99?\\.0\\.0": `),
      r[0],
    );
  }

  // Runtime code, comments and non-version strings are not minimums.
  assert.deepEqual(
    withServerMinimums({
      version: "v2.0.0",
      session:
        session +
        '; (semver/parse "99.0.0")\n(def s "see 9.0.0 notes")\n(def c \\")\n' +
        "(defn a [versions] (semver/parse (get versions core-version-key)))\n" +
        "(defn b [versions] (some-> versions (get core-version-key) (semver/parse)))\n" +
        "(defn c [v] (:major (semver/parse v)))\n",
      routes,
    }),
    [],
  );

  const none = withServerMinimums({ version: "v2.0.0", session: "(ns x)\n", routes });
  assert.match(none[0], /^server\/src\/sidekick\/reactive\/session\.clj: no version string literal found/);
});

test("the repository's version is above its server minimums", () => {
  assert.deepEqual(checkServerMinimums(repo), []);
});

test("runChecks fails on a raised server minimum and names it", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-minimums-run-"));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const run = (...args) =>
    assert.equal(spawnSync("git", args, { cwd: root }).status, 0, `git ${args.join(" ")}`);
  try {
    write("client/packages/version/src/version.ts", "const version = 'v2.0.0';\n");
    write(
      "server/src/sidekick/reactive/session.clj",
      '(def ^:private batch-messages-min-version\n  (semver/parse "0.22.75"))\n',
    );
    write("server/src/sidekick/dash/routes.clj", '(def cli-min-version (semver/parse "v0.19.0"))\n');
    run("init", "-q");
    run("add", "-A");
    run("-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "base");
    assert.deepEqual(runChecks({ root, base: "HEAD" }).failures, []);

    write(
      "server/src/sidekick/reactive/session.clj",
      '(def ^:private batch-messages-min-version\n  (semver/parse "9.0.0"))\n',
    );
    const r = runChecks({ root, base: "HEAD" });
    assert.equal(r.failures.length, 1, r.failures.join("\n"));
    assert.match(
      r.failures[0],
      /^server\/src\/sidekick\/reactive\/session\.clj:2 batch-messages-min-version "9\.0\.0": the SidekickDB version .* \(v2\.0\.0\) must be above/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("runChecks fails on a third-party test account added to a sandbox app", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-accounts-run-"));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const run = (...args) =>
    assert.equal(spawnSync("git", args, { cwd: root }).status, 0, `git ${args.join(" ")}`);
  try {
    write("client/packages/version/src/version.ts", "const version = 'v2.0.0';\n");
    write(
      "server/src/sidekick/reactive/session.clj",
      '(def ^:private batch-messages-min-version\n  (semver/parse "0.22.75"))\n',
    );
    write("server/src/sidekick/dash/routes.clj", '(def cli-min-version (semver/parse "v0.19.0"))\n');
    write("client/sandbox/app/.env.example", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=\n");
    run("init", "-q");
    run("add", "-A");
    run("-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "base");
    assert.deepEqual(runChecks({ root, base: "HEAD" }).failures, []);

    write(
      "client/sandbox/app/.env.example",
      "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=\nNEXT_PUBLIC_CLERK_KEY_SAMPLE=pk_test_xxx\n",
    );
    const r = runChecks({ root, base: "HEAD" });
    assert.equal(r.failures.length, 1, r.failures.join("\n"));
    assert.match(r.failures[0], /^client\/sandbox\/app\/\.env\.example:2: /);
    assert.match(r.failures[0], /read the value from the app's \.env/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the turbo cache prune job keeps actions: write only while it is main-only and uses no action", () => {
  const guard =
    "    if: github.ref == 'refs/heads/main' && needs.build.result == 'success'\n";
  failsWith(
    withWorkflows((d) =>
      edit(d, "js.yml", guard, "    if: needs.build.result == 'success'\n"),
    ),
    'job "prune-turbo-cache" holds a write right and must be guarded',
    'enabled job "prune-turbo-cache" asks for a write permission',
  );
  failsWith(
    withWorkflows((d) =>
      edit(
        d,
        "js.yml",
        guard,
        "    if: github.ref == 'refs/heads/main' || github.event_name == 'pull_request'\n",
      ),
    ),
    'job "prune-turbo-cache" holds a write right and must be guarded',
  );
  failsWith(
    withWorkflows((d) =>
      edit(
        d,
        "js.yml",
        "      - name: Delete older turbo entries on main\n",
        "      - uses: actions/checkout@v4\n      - name: Delete older turbo entries on main\n",
      ),
    ),
    'job "prune-turbo-cache" holds a write right and may not contain this line',
  );
  for (const step of ["      - { uses: actions/checkout@v4 }\n", '      - "uses": actions/checkout@v4\n'])
    failsWith(
      withWorkflows((d) =>
        edit(
          d,
          "js.yml",
          "      - name: Delete older turbo entries on main\n",
          `${step}      - name: Delete older turbo entries on main\n`,
        ),
      ),
      'job "prune-turbo-cache" holds a write right and may not contain this line',
    );
  for (const [from, to] of [
    ["      actions: write\n", "      actions: write\n    steps: *bsteps\n"],
    ["      actions: write\n", "      actions: write\n    <<: *defaults\n"],
    ["      actions: write\n", "      actions: write\n    steps: *b.steps\n"],
    ["      actions: write\n", "      actions: write\n    steps: [*bsteps]\n"],
    ["      actions: write\n", "      actions: write\n    steps: [ *co, *setup ]\n"],
    [
      "      - name: Delete older turbo entries on main\n",
      "      - ? uses\n        : actions/checkout@v4\n      - name: Delete older turbo entries on main\n",
    ],
    [
      "      - name: Delete older turbo entries on main\n",
      "      - name: Delete older turbo entries on main\n        with:\n          a: b\n",
    ],
    ["      actions: write\n", "      actions: write\n    env: &shared\n      A: b\n"],
    [
      "      - name: Delete older turbo entries on main\n",
      '      - "u\\x73es": actions/checkout@v4\n      - name: Delete older turbo entries on main\n',
    ],
  ])
    failsWith(
      withWorkflows((d) => edit(d, "js.yml", from, to)),
      'job "prune-turbo-cache" holds a write right and may not contain this line',
    );
  for (const key of ["container: node:22", "services:\n      db:\n        image: postgres"])
    failsWith(
      withWorkflows((d) =>
        edit(d, "js.yml", "      actions: write\n", `      actions: write\n    ${key}\n`),
      ),
      'job "prune-turbo-cache" holds a write right and may not contain this line',
    );
  failsWith(
    withWorkflows((d) =>
      edit(d, "js.yml", "      actions: write\n", "      actions: write\n      contents: write\n"),
    ),
    'enabled job "prune-turbo-cache" asks for a write permission: contents: write',
  );
  failsWith(
    withWorkflows((d) =>
      edit(
        d,
        "js.yml",
        "    container:\n      image: mcr.microsoft.com/playwright:v1.58.2-noble\n",
        "    permissions:\n      actions: write\n    container:\n      image: mcr.microsoft.com/playwright:v1.58.2-noble\n",
      ),
    ),
    'enabled job "build" asks for a write permission',
  );
});

// gen-llm-rules.ts writes the copies, LLM_RULES checks them: the targets of
// one that git does not ignore must be the copies of the other.
test("LLM_RULES lists the source and every target of gen-llm-rules.ts that git does not ignore", () => {
  const dir = "client/www/scripts";
  const src = fs.readFileSync(path.join(repo, dir, "gen-llm-rules.ts"), "utf8");
  const paths = (text) =>
    [...text.matchAll(/path\.join\(\s*__dirname,\s*'([^']+)',?\s*\)/g)].map((m) =>
      path.posix.join(dir, m[1]),
    );
  const template = paths(src.match(/^const TEMPLATE_PATH = .*$/m)[0]);
  const block = src.match(/^const TARGETS = \[[\s\S]*?^\];/m)[0];
  const targets = paths(block);
  // Anything left besides those entries, commas and comments is an entry
  // this test cannot read (a string literal, a variable, a spread, ...).
  const rest = block
    .replace(/^const TARGETS = \[|\];$/g, "")
    .replace(/path\.join\(\s*__dirname,\s*'[^']+',?\s*\)/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.match(rest, /^[\s,]*$/, `TARGETS entries this test cannot read: ${rest.trim()}`);
  // Git-ignored targets are build output (public/llm-rules); every other
  // target, committed or not, must be checked.
  const ignored = spawnSync("git", ["check-ignore", "--no-index", "--", ...targets], {
    cwd: repo,
    encoding: "utf8",
  }).stdout.split("\n").filter(Boolean);
  const copies = targets.filter((t) => !ignored.includes(t));
  assert.ok(copies.length > 0, "no target outside .gitignore found in gen-llm-rules.ts");
  assert.deepEqual(template, [LLM_RULES[0]]);
  assert.deepEqual(copies.sort(), LLM_RULES.slice(1).sort());
});

test("every agent rules copy must equal the canonical file", () => {
  assert.deepEqual(checkLlmRules(repo), []);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-rules-"));
  try {
    for (const f of LLM_RULES) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), "rules\n");
    }
    assert.deepEqual(checkLlmRules(root), []);
    fs.writeFileSync(path.join(root, LLM_RULES[2]), "old rules\n");
    assert.deepEqual(checkLlmRules(root), [
      `${LLM_RULES[0]} and ${LLM_RULES[2]} differ (regenerate with client/www/scripts/gen-llm-rules.ts)`,
    ]);
    fs.rmSync(path.join(root, LLM_RULES[1]));
    assert.deepEqual(checkLlmRules(root), [
      `${LLM_RULES[1]} is missing (regenerate with client/www/scripts/gen-llm-rules.ts)`,
      `${LLM_RULES[0]} and ${LLM_RULES[2]} differ (regenerate with client/www/scripts/gen-llm-rules.ts)`,
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("two migrations with one version number fail", () => {
  const dir = "server/resources/migrations/";
  const ok = [
    `${dir}71_add_required_file_size.up.sql`,
    `${dir}71_required_file_size.down.sql`,
    `${dir}127_sidekick_names.up.sql`,
    `${dir}127_sidekick_names.down.sql`,
    "server/src/sidekick/core.clj",
  ];
  assert.deepEqual(checkMigrationVersions(ok), []);
  const found = checkMigrationVersions([
    ...ok,
    `${dir}127_upstream_change.up.sql`,
    `${dir}127_upstream_change.down.sql`,
  ]);
  assert.equal(found.length, 2);
  assert.match(found[0], /version 127 up is used by sidekick_names, upstream_change/);
  assert.match(found[1], /version 127 down is used by sidekick_names, upstream_change/);
});

test("checkPgSettings reports a Postgres setting PG_SETTINGS does not know", () => {
  const texts = {
    "server/resources/migrations/1_x.up.sql":
      "select current_setting('instant.wal_msg_app_id', true);\n" +
      "select current_setting('instant.new_thing', true);\n",
    "server/src/sidekick/x.clj":
      '(set_config "instant.allow_system_catalog_app_attr_update" "true" true)\n' +
      "select set_config('instant.other_setting', ?::text, true)\n",
  };
  const out = checkPgSettings("/nonexistent", texts);
  assert.equal(out.length, 2, out.join("\n"));
  assert.match(
    out[0],
    /^server\/resources\/migrations\/1_x\.up\.sql: Postgres setting instant\.new_thing /,
  );
  assert.match(
    out[1],
    /^server\/src\/sidekick\/x\.clj: Postgres setting instant\.other_setting /,
  );
});

test("the repository's Postgres settings are all in PG_SETTINGS", () => {
  assert.deepEqual(
    checkPgSettings(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
    ),
    [],
  );
});
