// SidekickDB package-rename rules, shared by normalize-rename.mjs, sync.mjs
// and check.mjs.
//
// This file encodes the rename from PR #7 (merge d3e2719e):
//   @instantdb/<name>   -> @sidekickdb/<name>   (the 16 workspace packages)
//   instant-cli         -> @sidekickdb/cli (package), sidekick-cli (binary)
//   create-instant-app  -> create-sidekick-app
// and, in the files listed in DOCS_HOST_PATHS only,
//   https://(www.)instantdb.com/docs/... -> https://sidekickdb.co/docs/...
//   https://github.com/instantdb/instant[/tree|blob/main...]
//                                       -> https://github.com/SidekickDB/sidekick...
// and the paths SidekickDB moved (PATH_RENAMES: files and references to them,
// among them the CLI's config files instant.{schema,perms,config,email}.* ->
// sidekick.*),
// and the wire identifiers (WIRE_RULES: headers, the CLI's User-Agent, the
// cross-tab channel, the session `versions` keys, the keys of a refresh-ok
// computation, also in server/),
// together with the paths that are never touched and the allowlist of old
// names that stay on purpose (history). @instantdb/eventsource is not renamed either: admin has its own
// copy (VENDORED_SCOPED), so the old name is reported wherever it appears.
//
// Only mechanical, unambiguous rewrites are applied. Anything that needs a
// judgement call (for example prose that says "instant-cli" without a
// runner in front of it) is reported as a leftover instead of rewritten.
//
// Keep this file free of side effects: it is imported by the tests.

import path from "node:path";

export const SCOPED_PACKAGES = [
  "admin",
  "components",
  "core",
  "expo-sqlite",
  "mcp",
  "platform",
  "react",
  "react-common",
  "react-native",
  "react-native-mmkv",
  "resumable-stream",
  "solidjs",
  "svelte",
  "version",
  "vue",
  "webhooks",
];

// @instantdb/* packages that are NOT ours and must keep their name.
export const THIRD_PARTY_SCOPED = [];

// @instantdb/* packages SidekickDB replaced with its own copy, and where the
// copy is. Any use of the old name is a leftover.
export const VENDORED_SCOPED = {
  eventsource: "client/packages/admin/src/eventsource/",
};

const SCOPED = new Set(SCOPED_PACKAGES);
const THIRD_PARTY = new Set(THIRD_PARTY_SCOPED);
const VENDORED = new Map(Object.entries(VENDORED_SCOPED));

function vendoredHint(name) {
  return `@instantdb/${name} is replaced by SidekickDB's own copy in ${VENDORED.get(name)}: import that instead and do not add the dependency (UPSTREAM.md, "Own copy of eventsource in admin")`;
}

// ---------------------------------------------------------------------------
// Paths that are never rewritten (and never scanned for leftovers), except
// by the environment-variable rule (ENV_RULE) and the path rules.

// Directory prefixes, relative to the repository root, with trailing slash.
export const EXCLUDED_DIRS = [
  "server/",
  "self-hosting/",
  ".github/",
  "scripts/upstream/", // this tooling names the old identifiers on purpose
  "scripts/bench/self-hosted/results/", // recorded benchmark results are history
];

// Exact files.
export const EXCLUDED_FILES = [
  "LICENSE",
  "LICENSE.md",
  "NOTICE",
  "UPSTREAM.md",
  // The old-name check's allowlist spells the old names it allows.
  "scripts/brand/old-name-allowlist.txt",
];

// Lockfiles are only ever changed by the package manager.
export const LOCKFILE_BASENAMES = [
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
];

export function isLockfile(file) {
  return LOCKFILE_BASENAMES.includes(path.posix.basename(file));
}

export function isExcluded(file) {
  const f = toPosix(file);
  if (EXCLUDED_FILES.includes(f)) return true;
  if (EXCLUDED_DIRS.some((d) => f.startsWith(d))) return true;
  if (isLockfile(f)) return true;
  return false;
}

function toPosix(file) {
  return file.split(path.sep).join("/").replace(/^\.\//, "");
}

// ---------------------------------------------------------------------------
// Paths SidekickDB moved. Each rule moves every path under `from` to the same
// place under `to` (directory prefixes from the repository root, with a
// trailing slash; or one exact file). In a sync, sync.mjs applies them to
// upstream's side: an upstream change to a file at an old path is merged
// into the file at the new path, and a file upstream adds at an old path is
// moved. check.mjs fails on a tracked file at an old path.
//
// References to a moved path in text are rewritten too, in every file except
// UNTOUCHED ones, so also in the excluded directories (a workflow that names
// the directory). `refs` lists [old, new] pairs; the default is the rule's own
// paths without the trailing slash. A ref is replaced where it is not part of
// a longer name, so `client/packages/a` is not rewritten in `client/packages/ab`.

// server/src/<ns>/model/instant_<name>.clj and the test, by <name>.
const SQL_MODEL_FILES = [
  "src/cli_login.clj",
  "src/oauth_code.clj",
  "src/oauth_redirect.clj",
  "src/personal_access_token.clj",
  "src/profile.clj",
  "src/stripe_customer.clj",
  "src/subscription.clj",
  "src/user.clj",
  "src/user_magic_code.clj",
  "src/user_refresh_token.clj",
  "test/user_test.clj",
];

// A rule with `match` (a regex for the whole path) and `to` (its
// replacement) renames a file wherever it is instead, and has no `refs`
// (a rule in PATH_RULES rewrites the references). It is applied after the
// prefix rule that matches the same path, if any.

// Where the SDK identifiers are renamed: the client workspace and the
// examples, not the site's public data files.
export function inIdentifierScope(file) {
  return (
    /^(client|examples)\//.test(file) && !file.startsWith("client/www/public/")
  );
}

const SDK_FILE_RE =
  /^((?:client\/(?!www\/public\/)|examples\/)(?:.*\/)?)([^/]*?)([Ii])nstant(?=[A-Z][^/]*$)/;

export const PATH_RENAMES = [
  {
    // The CLI's config files, read and written only under the new names.
    // Not in server/ (server/flags-config is the server's).
    match:
      /^((?:client|examples)\/(?:.*\/)?)instant\.(schema|perms|config|email)(?=\.[^/]+$)/,
    to: "$1sidekick.$2",
    refs: [],
  },
  {
    // Source files named after an identifier (InstantError.ts,
    // getUserFromInstantCookie.ts, instantConfig.ts, InstantProvider.tsx):
    // the identifier rule renames the name, and with it the imports.
    match: SDK_FILE_RE,
    to: (_m, dir, pre, i) => `${dir}${pre}${i === "I" ? "S" : "s"}idekick`,
    refs: [],
  },
  {
    // The starters' route handler (app/api/instant/route.ts,
    // routes/api/instant.ts); "starter-route" renames the route.
    match:
      /^((?:client|examples)\/(?:.*\/)?api\/)instant(?=\/|\.[cm]?[jt]sx?$)/,
    to: "$1sidekick",
    refs: [],
  },
  {
    // SideQL rename, step 3: the server's files named after the query
    // language (db/instaql.clj, db/instaql_topic.clj, util/instaql.clj and
    // their tests); "sideql-names" renames the namespaces and the
    // references to the files. Not an applied migration's file: its name
    // is part of what golang-migrate applied.
    match: /^(server\/(?!resources\/migrations\/)(?:.*\/)?[^/]*?)insta(ql|ml|tx)(?=[^/]*$)/,
    to: "$1side$2",
    refs: [],
  },
  // The first prefix rule that matches decides: a file before its directory.
  {
    from: "client/packages/create-instant-app/__tests__/e2e/create-instant-app.e2e.test.ts",
    to: "client/packages/create-sidekick-app/__tests__/e2e/create-sidekick-app.e2e.test.ts",
  },
  {
    from: "client/packages/create-instant-app/",
    to: "client/packages/create-sidekick-app/",
    refs: [["packages/create-instant-app", "packages/create-sidekick-app"]],
  },
  {
    // The docs page and its route.
    from: "client/www/app/docs/create-instant-app/",
    to: "client/www/app/docs/create-sidekick-app/",
    refs: [["/docs/create-instant-app", "/docs/create-sidekick-app"]],
  },
  // The model namespaces named after a SQL table (SQL_RULES rename the
  // namespaces), at upstream's path and at the path before the SQL rename.
  ...SQL_MODEL_FILES.flatMap((f) => [
    {
      from: `server/${f.replace(/^(src|test)\//, "$1/instant/model/instant_")}`,
      to: `server/${f.replace(/^(src|test)\//, "$1/sidekick/model/sidekick_")}`,
    },
    {
      from: `server/${f.replace(/^(src|test)\//, "$1/sidekick/model/instant_")}`,
      to: `server/${f.replace(/^(src|test)\//, "$1/sidekick/model/sidekick_")}`,
    },
  ]),
  {
    // The agent rules; every copy is generated from it (gen-llm-rules.ts).
    from: "client/www/lib/intern/instant-rules.md",
    to: "client/www/lib/intern/sidekick-rules.md",
    // The file name alone also names the task tracker's copy, moved below.
    refs: [["instant-rules.md", "sidekick-rules.md"]],
  },
  {
    from: "client/sandbox/task-tracker/instant-rules.md",
    to: "client/sandbox/task-tracker/sidekick-rules.md",
  },
  {
    from: "client/www/data/tutorial-snippets/todos-update-delete-instant.tsx",
    to: "client/www/data/tutorial-snippets/todos-update-delete-sidekick.tsx",
  },
  // The sandbox's own chat route handlers, renamed only inside the sandbox
  // app (refsIn). Its /api/instant route handler, like the starters', is
  // the "match" rule's above and "starter-route"'s.
  {
    from: "client/sandbox/react-nextjs/app/api/chat-instant-stream/",
    to: "client/sandbox/react-nextjs/app/api/chat-sidekick-stream/",
    refs: [["/api/chat-instant-stream", "/api/chat-sidekick-stream"]],
    refsIn: "client/sandbox/react-nextjs/",
  },
  {
    from: "client/sandbox/react-nextjs/app/api/chat-instant/",
    to: "client/sandbox/react-nextjs/app/api/chat-sidekick/",
    refs: [["/api/chat-instant", "/api/chat-sidekick"]],
    refsIn: "client/sandbox/react-nextjs/",
  },
  // SideQL rename, step 4: core's query, transaction and tx-builder modules
  // and their tests ("sideql-word" renames the imports).
  ...[
    "src/instaql.ts",
    "src/instaml.ts",
    "src/instatx.ts",
    "src/model/instaqlResult.js",
    "__tests__/src/instaql.test.ts",
    "__tests__/src/instaql.bench.ts",
    "__tests__/src/instaqlInference.test.ts",
    "__tests__/src/instaml.test.ts",
  ].map((f) => ({
    from: `client/packages/core/${f}`,
    to: `client/packages/core/${f.replace(/insta(?=ql|ml|tx)/, "side")}`,
  })),
  // SideQL rename, step 5: the docs pages, whose routes move with them (no
  // redirect from the old ones), and the docs images named after the
  // languages ("sideql-word" renames the links in the pages).
  {
    from: "client/www/app/docs/instaql/",
    to: "client/www/app/docs/sideql/",
    refs: [["/docs/instaql", "/docs/sideql"]],
  },
  {
    from: "client/www/app/docs/instaml/",
    to: "client/www/app/docs/sideml/",
    refs: [["/docs/instaml", "/docs/sideml"]],
  },
  {
    match: /^(client\/www\/public\/img\/docs\/)insta(ql|ml)(?=-[^/]*$)/,
    to: "$1side$2",
    refs: [],
  },
  // The server's source, tests and Java package (SERVER_NS_RULES rename the
  // namespaces in them).
  { from: "server/src/instant/", to: "server/src/sidekick/" },
  { from: "server/test/instant/", to: "server/test/sidekick/" },
  { from: "server/src/java/instant/", to: "server/src/java/sidekick/" },
  // An applied migration's file name; golang-migrate records only the
  // version, so the contents stay as they are.
  ...["up", "down"].map((d) => ({
    from: `server/resources/migrations/58_instant_oauth_provider.${d}.sql`,
    to: `server/resources/migrations/58_sidekick_oauth_provider.${d}.sql`,
  })),
];

// Never rewritten at all, not even path references: the files that name the
// old paths on purpose, and lockfiles (regenerated by the package manager).
export function isUntouched(file) {
  const f = toPosix(file);
  return (
    EXCLUDED_FILES.includes(f) ||
    f.startsWith("scripts/upstream/") ||
    f.startsWith("scripts/bench/self-hosted/results/") ||
    isLockfile(f)
  );
}

function ruleFor(file, side) {
  const f = toPosix(file);
  return PATH_RENAMES.find(
    (r) =>
      !r.match &&
      (r[side].endsWith("/") ? f.startsWith(r[side]) : f === r[side]),
  );
}

const matchRuleFor = (f) => PATH_RENAMES.find((r) => r.match?.test(f));

/** The path a file has in SidekickDB: moved if it is under an old path. */
export function renamePath(file) {
  const f = toPosix(file);
  const r = ruleFor(f, "from");
  const moved = r ? r.to + f.slice(r.from.length) : f;
  const m = matchRuleFor(moved);
  return m ? moved.replace(m.match, m.to) : moved;
}

/** The rule that moved a path away from `file`, or null. */
export function movedFrom(file) {
  return ruleFor(file, "from") || matchRuleFor(toPosix(file)) || null;
}

/** True if `file` is under a path some rule moves files to. */
export function isMoveTarget(file) {
  return Boolean(ruleFor(file, "to"));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A path in a link to Instant's site or repository names Instant's copy,
// which did not move: `https://www.instantdb.com/docs/create-instant-app`,
// `github.com/instantdb/instant/tree/main/client/packages/...`. True if the
// text before a match ends inside such a link (no space, quote, comma or
// bracket in between). A docs link that "docs-host" moved to sidekickdb.co first is not
// one of these, so it gets the new path.
const LINK_TAIL = /[^\s'"`()<>[\]{},]*$/;
const INSTANT_LINK =
  /(?:^|\/\/|[^\w.-])(?:[\w-]+\.)*instantdb\.com(?![\w-])|github\.com\/instantdb\//i;

export function inInstantLink(before) {
  return INSTANT_LINK.test(` ${before.match(LINK_TAIL)[0]}`);
}

/** A replacement that leaves matches inside an Instant link alone. */
function outsideInstantLinks(to) {
  return (m, ...args) => {
    const at = args.at(-2);
    const str = args.at(-1);
    return inInstantLink(str.slice(0, at)) ? m : to;
  };
}

export const PATH_REF_RULES = PATH_RENAMES.flatMap((r) =>
  (r.refs || [[r.from.replace(/\/$/, ""), r.to.replace(/\/$/, "")]]).map(
    ([from, to]) => ({
      id: "path-ref",
      re: new RegExp(
        `${/^[\w-]/.test(from) ? "(?<![\\w-])" : ""}${escapeRe(from)}(?![\\w-])`,
        "g",
      ),
      to: outsideInstantLinks(to),
      from,
      only: r.refsIn
        ? (file) => toPosix(file).startsWith(r.refsIn)
        : undefined,
    }),
  ),
);

// ---------------------------------------------------------------------------
// Environment variables: INSTANT_* and its prefixed forms
// (NEXT_PUBLIC_INSTANT_APP_ID, VITE_INSTANT_APP_ID, ...) become SIDEKICK_*.
// The old names are not read anywhere any more. This rule also runs in the
// excluded directories (server/, self-hosting/, .github/), where only it,
// the path references and (in server/) the wire rules run; not in UNTOUCHED
// files or applied migrations.

export const ENV_RULE = {
  id: "env-var",
  re: /(?<![A-Z0-9])INSTANT_/g,
  to: "SIDEKICK_",
};

// Applied migrations are history.
const MIGRATIONS_DIR = "server/resources/migrations/";

function envRuleApplies(file) {
  return !file.startsWith(MIGRATIONS_DIR);
}

// ---------------------------------------------------------------------------
// Server namespaces: upstream's Clojure namespaces instant.* are sidekick.*
// and its Java package instant is sidekick (the files moved with
// PATH_RENAMES). SERVER_NS_RULES rename every spelling in server/, which is
// otherwise excluded: ns forms, requires, imports, fully qualified symbols
// and keywords, class names in strings, -m main options, tool configuration,
// the instant.env JVM property, metric paths, classpath resources and paths
// relative to server/. Applied migrations are not touched. Elsewhere,
// SERVER_NS_REF names a server namespace only by its directory, its entry
// point or the JVM property, since `instant.` is also a JavaScript variable
// there (`instant.init(...)`).
//
// Left alone: the JDK class java.time.Instant (`Instant/now`, `^Instant`,
// `.toInstant`: the rules match the lower-case word only); Postgres settings
// such as 'instant.wal_msg_app_id' (SQL_RULES rename them, "pg-setting");
// `instant-*` and `instant_*` names inside a namespace
// (`sidekick.model.instant-user`, named after its SQL table: SQL_RULES); the
// CLI's config files (instant.schema, instant.perms, instant.email,
// instant.config.ts).

const NS_START = String.raw`(?<=^|[^\w.$/-]|-D)instant`;
// The Postgres settings the migrations' triggers read (current_setting) and
// the server sets. "pg-setting" (SQL_RULES) renames them to sidekick.*, in any
// spelling; the namespace rules leave them to it.
export const PG_SETTINGS = ["wal_msg_", "allow_system_catalog_"];
const PG_SETTING = new RegExp(
  String.raw`^instant\.(?:${PG_SETTINGS.join("|")})`,
);
const CONFIG_FILE =
  /^instant\.(?:(?:schema|perms|email)(?![\w-])|config\.(?:[cm]?[jt]sx?|json)\b)/;

export const SERVER_NS_RULES = [
  {
    id: "server-ns",
    // instant.core, instant.util.exception/type, "instant.SocketWrapper",
    // -Dinstant.env, and #"instant\..*-test" in a regex.
    re: new RegExp(String.raw`${NS_START}(?=\.[A-Za-z]|\\\.)`, "g"),
    to: (m, at, str) => {
      const rest = str.slice(at);
      return PG_SETTING.test(rest) || CONFIG_FILE.test(rest) ? m : "sidekick";
    },
  },
  {
    id: "server-ns-import",
    // A class in the package's root: (:import (instant SocketWrapper)).
    re: /(?<=\(\s*)instant(?=\s+[A-Z]\w*[\s)])/g,
    to: "sidekick",
  },
  {
    id: "java-package",
    re: /(?<=^\s*package\s+)instant(?=;)/g,
    to: "sidekick",
  },
  {
    id: "server-ns-resource",
    // (io/resource "instant/config.clj")
    re: /(?<=["'])instant(?=\/[\w/.-]*\.(?:clj[cs]?|edn|java)["'])/g,
    to: "sidekick",
  },
  {
    id: "server-ns-path",
    // Paths relative to server/: src/instant/config.clj,
    // "src/java/instant/socketutil", /test/instant/.
    // A link to upstream's file keeps upstream's path.
    re: /(?<![\w-])((?:src|test|java)\/)instant(?=\/|["'`])/g,
    to: (m, dir, at, str) =>
      inInstantLink(str.slice(0, at)) ? m : `${dir}sidekick`,
  },
];

// Where in a Clojure file a match is: in a string (and whether it is a
// docstring), in a `;` comment, in a top-level `(comment ...)` form. The
// state at the start of each line is computed once per file (normalizeText);
// a rule reads it for the position in the line it is applied to. A string
// after the name of a `def` is its value, so `def` has no docstring here.
const CLJ_DEF_HEADS = new Set([
  "ns",
  "defn",
  "defn-",
  "defmacro",
  "defmulti",
  "defprotocol",
]);

function cljStart() {
  return {
    depth: 0,
    head: "",
    elem: -1,
    token: false,
    str: false,
    doc: false,
    comment: false,
    meta: false,
  };
}

function cljScan(s, text, end = text.length) {
  for (let i = 0; i < end; i++) {
    const c = text[i];
    if (s.str) {
      if (c === "\\") i++;
      else if (c === '"') s.str = false;
      continue;
    }
    if (s.comment) {
      if (c === "\n") s.comment = false;
      continue;
    }
    if (c === ";") s.comment = true;
    else if (c === "\\") {
      i++;
      s.token = true;
    } else if (c === '"') {
      if (s.depth === 1) s.elem++;
      s.str = true;
      s.doc = s.depth === 1 && s.elem === 2 && CLJ_DEF_HEADS.has(s.head);
      s.token = false;
    } else if ("([{".includes(c)) {
      if (s.depth === 0) {
        s.head = "";
        s.elem = -1;
      } else if (s.depth === 1) s.elem++;
      s.depth++;
      s.token = false;
    } else if (")]}".includes(c)) {
      if (s.depth > 0) s.depth--;
      s.token = false;
    } else if (/[\s,]/.test(c)) s.token = false;
    else if (s.depth === 1) {
      // Metadata (^:private, ^String) is not an element.
      if (!s.token) s.meta = c === "^";
      if (!s.token && !s.meta) s.elem++;
      if (s.elem === 0 && !s.meta) s.head += c;
      s.token = true;
    }
  }
  return s;
}

function cljLineStates(lines) {
  const s = cljStart();
  return lines.map((line) => {
    const at = { ...s };
    cljScan(s, line);
    return at;
  });
}

let CLJ = { file: "", line: null };

// The position `at` of `seg`, the line being renamed in a Clojure file.
function cljPosition(seg, at) {
  if (!CLJ.line) return null;
  const s = cljScan({ ...CLJ.line }, seg, at);
  return {
    string: s.str,
    docstring: s.str && s.doc,
    comment: s.comment,
    commentForm: s.depth > 0 && s.head === "comment",
  };
}

// An address in a REPL `(comment ...)` form, a `;` comment or a docstring,
// in a test, or in sample data; not one in live code, which the old-name
// gate and check.mjs report.
function exampleAddressAllowed(seg, at) {
  if (/^server\/(test|resources\/sample_triples)\//.test(CLJ.file)) return true;
  const p = cljPosition(seg, at);
  return !!p && (p.comment || p.docstring || p.commentForm);
}

// A symbol: not in a string or a comment.
function inCljCode(seg, at) {
  const p = cljPosition(seg, at);
  return !!p && !p.string && !p.comment;
}

// Other names in server/ (not in applied migrations) that carry the old name
// where a rule can tell: the point-in-time word in `signing-instant` (the
// time an S3 URL is signed for), the server's uberjar, and the brand in the
// expansion of ISN (the acronym and the `isn` name stay).
export const SERVER_TEXT_RULES = [
  {
    id: "signing-time",
    // signing-instant, :signing-instant, bucketed-signing-instant,
    // example-signing-instant.
    re: /signing-instant(?![\w-])/g,
    to: "signing-time",
  },
  {
    id: "server-jar",
    re: /(?<![\w-])instant-standalone\.jar\b/g,
    to: "sidekick-standalone.jar",
  },
  {
    id: "isn-expansion",
    // "an Instant Sequence Number" -> "a Sequence Number".
    re: /\b(?:([Aa])n )?Instant ([Ss]equence [Nn]umber)\b/g,
    to: (_m, a, rest) => `${a ? `${a} ` : ""}${rest}`,
  },
  {
    id: "config-app-name",
    // config/instant-config-app-id and the local instant-config-app.
    re: /(?<![\w-])instant-config-app(?![\w])/g,
    to: "sidekick-config-app",
  },
  {
    id: "internal-ex",
    // An optional find-/handle- prefix, then ex, ex-data, ex->..., exception
    // or error: instant-ex, instant-ex-data, find-instant-exception,
    // handle-instant-exception, ::instant-exception, instant-error, the log
    // prefix "[instant-exception]" and span names such as
    // "instant-ex/bad-request".
    re: /(?<![\w-])(find-|handle-)?instant-(ex-data|ex|exception|error)(?![\w]|-(?!>))/g,
    to: (_m, prefix, word) => `${prefix || ""}sidekick-${word}`,
  },
  {
    id: "grpc-services",
    // The gRPC services between nodes and the functions that define them.
    re: /\bInstant(Streams|Testing)\b|(?<![\w-])instant-(test|stream|invalidator)-service(?![\w-])/g,
    to: (_m, service, fn) =>
      service ? `Sidekick${service}` : `sidekick-${fn}-service`,
  },
  {
    id: "hazelcast-names",
    // Hazelcast's instance and cluster names; upstream's version stays.
    re: /(?<![\w-])instant-(hz|server)-v(\d+)(?![\w-])/g,
    to: "sidekick-$1-v$2",
  },
  {
    id: "tracer-service",
    // The tracer's service name.
    re: /(?<=["'])instant-server(?=["'])/g,
    to: "sidekick-server",
  },
  {
    id: "oauth-cookie-prefix",
    // The prefix of the __session cookie that holds an OAuth sign-in in
    // progress (runtime/routes.clj) and its test.
    re: /(?<=cookie-value-prefix "|__session=)instantdb_(?=")/g,
    to: "sidekick_",
  },
  {
    id: "byop-app-id",
    // config/instant-on-instant-app-id (its variable is already
    // SIDEKICK_ON_SIDEKICK_APP_ID).
    re: /(?<![\w-])instant-on-instant-app-id(?![\w-])/g,
    to: "sidekick-on-sidekick-app-id",
  },
  {
    id: "verified-names",
    // The server's own verification of a custom sender: instant-verified?
    // (dash/routes.clj) and instant-verified-sender? (magic_code_auth.clj).
    re: /(?<![\w-])instant-verified(-sender)?\?/g,
    to: "server-verified$1?",
  },
  {
    id: "internal-alias",
    // [sidekick.storage.s3 :as instant-s3], [... app-members :as
    // instant-app-members], [... org-members :as instant-org-members].
    re: /(?<![\w-])instant-(s3|app-members|org-members)(?![\w-])/g,
    to: "sidekick-$1",
  },
  {
    id: "cel-names",
    // Server-built CEL names, never written by a user or stored: the
    // DataKey field (instant-attr, .instant_attr) and the date function of
    // the InstaQL topic compiler (instant_date_eq, _instant_date_eq_dyn_int,
    // instant-date-eq-fn-decl).
    re: /\binstant([-_])attr\b|(?<![\w-])instant([-_])date([-_])eq(?=$|[^\w-]|-fn-(?:decl|binding)\b)|(?<=\b_)instant(_date_eq_dyn_int)\b/g,
    to: (_m, a, b, c, d) =>
      a
        ? `checked${a}attr`
        : d
          ? `sidekick${d}`
          : `sidekick${b}date${c}eq`,
  },
  {
    id: "example-address",
    // Addresses at upstream's domain in REPL `(comment ...)` forms, `;`
    // comments, docstrings, tests and sample data: the same mailbox at
    // example.com. One in live code is left for the old-name gate and
    // check.mjs to report.
    re: /(?<=[\w.+-]@(?:[\w-]+\.)*)instantdb\.com(?![\w-]|\.\w)/g,
    to: (m, at, seg) => (exampleAddressAllowed(seg, at) ? "example.com" : m),
  },
  {
    id: "upstream-links",
    // Links to upstream's pull requests and issues in comments keep the
    // number for a merger: "upstream pull request #869".
    re: /https:\/\/github\.com\/instantdb\/instant\/pull\/(\d+)|\binstantdb\/instant#(\d+)/g,
    to: (_m, pr, issue) =>
      pr ? `upstream pull request #${pr}` : `upstream issue #${issue}`,
  },
  {
    id: "time-tag",
    // The print tag of java.time.Instant (util/date.clj) and its reader
    // (resources/data_readers.clj). Nothing prints a value with it and reads
    // it back: nippy, Hazelcast and the database carry the JDK type itself.
    re: /(?<=#)instant(?= )|(?<=^\{)instant(?= )/g,
    to: "sidekick/time",
  },
  {
    id: "time-keyword",
    // :instant as a keyword: the type expected in an error map (a date),
    // otherwise a key or value in a test.
    re: /(?<![\w:-]):instant(?![\w./-])/g,
    to: (_m, at, str) =>
      str.slice(0, at).endsWith(":expected ") ? ":date" : ":time",
  },
  {
    id: "time-word",
    // The point-in-time word in function and local names: date-str->instant,
    // instant->timestamp, timestamp->instant, instant-gt, parse-instant,
    // pg-epoch-instant, instant-for-bucket. Symbols in Clojure files only,
    // not prose or string contents.
    re: /(?<=->|[a-z]-)(?<!near-)instant(?![\w-]|->)|(?<![\w-])instant(?=->|-(?:gte?|lte?|for-bucket)(?![\w-]))/g,
    to: (m, at, seg) => (inCljCode(seg, at) ? "time" : m),
    only: (file) => file.endsWith(".clj"),
  },
  {
    id: "time-local",
    // A local named instant, in Clojure: [instant], (.getNano instant).
    // Not an option's value (-d instant: SQL_RULES), not prose or string
    // contents.
    re: /(?<=[[(]|[\w.;)\]] |^\s*)(?<!-\w )instant(?=[\] )\r\n]|$)/g,
    to: (m, at, seg) => (inCljCode(seg, at) ? "time" : m),
    only: (file) => file.endsWith(".clj"),
  },
  {
    id: "stream-names",
    // The app stream's gRPC call and its credits flag (read from the
    // config app; a value stored under the old name falls back to the
    // default).
    re: /(?<![\w-])subscribe-to-instant-stream(?![\w-])|(?<=:)instant-(stream-credits)(?![\w-])/g,
    to: (m, flag) => (flag ? flag : "subscribe-to-stream"),
  },
  {
    id: "server-misc-names",
    // The admin rate-limit bucket, the restore upload directory, the
    // logging exporter's name, clone cluster ids and their AWS tags, the
    // test buckets' defaults and a test's org and its name.
    re: /(?<=__)instant(?=-admin-)|(?<![\w-])instant(?=-restore-uploads\b|-clone-|:(?:purpose|source-cluster)\b)|(?<=")Instant(?=LoggingExporter")|(?<![\w-])instantdb(?=-test-(?:bucket|app-backups)\b)|(?<![\w-])instant(?=-org-eid\b)|(?<=org-name-aid ")InstantDB(?=")/g,
    to: (m) =>
      m === "InstantDB" ? "SidekickDB" : m === "Instant" ? "Sidekick" : "sidekick",
  },
  {
    id: "sideql-article-server",
    // SideQL rename, step 3: "an instaql query" -> "a sideql query" in
    // docstrings and comments, before "sideql-names" renames the word.
    re: /(?<![\w$-])([Aa])n (?=`?[Ii]nsta(?:QL|ML|ql|ml|tx))/g,
    to: "$1 ",
  },
  {
    id: "sideql-names",
    // SideQL rename, step 3: upstream's names for the query and transaction
    // languages, in every spelling and inside longer names: the namespaces
    // (instant.db.instaql, instant.util.instaql), functions and locals, the
    // reactive store's :instaql-query/* attributes, span, transaction and
    // trace attribute names, the stored toggle :instaql-topic-compiler (read
    // under the new name only), comments and the docs link /docs/instaml.
    // The library instaparse does not match.
    re: /([Ii])nsta(QL|ML|ql|ml|tx)/g,
    to: (_m, i, rest) => `${i === "I" ? "S" : "s"}ide${rest}`,
  },
];

// The namespace directories under server/src/instant and server/test/instant.
export const SERVER_NS_DIRS = [
  "admin",
  "auth",
  "dash",
  "data",
  "db",
  "intern",
  "jdbc",
  "lib",
  "model",
  "oauth-apps",
  "reactive",
  "runtime",
  "scratch",
  "scripts",
  "storage",
  "superadmin",
  "util",
];

export const SERVER_NS_REF = {
  id: "server-ns-ref",
  // instant.util.semver, instant.reactive.ephemeral/init-hz, instant.core,
  // -Dinstant.env.
  re: new RegExp(
    String.raw`(?<![\w.$/@-])instant(?=\.(?:${SERVER_NS_DIRS.join("|")})[./][a-z]|\.(?:core|test-core)(?![\w.-]))|(?<=-D)instant(?=\.env\b)`,
    "g",
  ),
  to: "sidekick",
};

export function inServerNsDir(file) {
  const f = toPosix(file);
  return (
    f.startsWith("server/") && !f.startsWith("server/resources/migrations/")
  );
}

// The namespace rules for an excluded file: all of them in server/, none in
// applied migrations, SERVER_NS_REF in the other excluded directories.
function serverNsRulesFor(file) {
  if (inServerNsDir(file))
    return [...SERVER_NS_RULES, ...SERVER_TEXT_RULES].filter(
      (r) => !r.only || r.only(file),
    );
  return toPosix(file).startsWith("server/") ? [] : [SERVER_NS_REF];
}

// ---------------------------------------------------------------------------
// SQL objects, Postgres settings and stack defaults. The migration
// 127_sidekick_names renames upstream's instant_* tables, their indexes and
// constraints and the enum type to sidekick_*, and makes the trigger
// functions read sidekick.* settings. SQL_RULES rename every reference in
// server/: table names in SQL and in honeysql keywords (:instant_users,
// :instant-users), the model namespaces, files and aliases named after a
// table (sidekick.model.instant-user, instant-user-model), the Stripe
// metadata keys instant_user_id and instant_org_id, the Postgres settings,
// the advisory lock names and the development database name. They also run
// in a migration upstream adds after 126: it runs after 127_sidekick_names,
// so it must use the new names. They never run in the applied migrations
// before it, or in 127_sidekick_names, which names both. STACK_RULES rename
// the database, user and bucket defaults and the swarm stack name in
// self-hosting/.

export const SIDEKICK_NAMES_MIGRATION =
  "server/resources/migrations/127_sidekick_names.";
const SIDEKICK_NAMES_VERSION = 127;

/** A migration that runs after 127_sidekick_names (upstream's, at a sync). */
export function isMigrationAfterRename(file) {
  const f = toPosix(file);
  const m = f.match(/^server\/resources\/migrations\/(\d+)_/);
  return Boolean(
    m &&
      Number(m[1]) >= SIDEKICK_NAMES_VERSION &&
      !f.startsWith(SIDEKICK_NAMES_MIGRATION),
  );
}

// The words after instant_ or instant- that name one of the renamed tables
// (users, user_refresh_tokens, oauth_app_clients, ...), the enum type, a
// model namespace or alias (instant-user-model) or a Stripe metadata key.
const SQL_TABLE_WORDS = String.raw`users?|profiles?|oauth|stripe|subscriptions?|cli[-_]logins?|personal[-_]access|org[-_]id`;

export const SQL_RULES = [
  {
    id: "sql-name",
    // instant_users, :instant-oauth-apps, sidekick.model.instant-user,
    // instant-user-model, get-by-instant-user-id, "instant_org_id". Not
    // _instant_oauth_redirect (a URL parameter the client reads).
    re: new RegExp(
      String.raw`(?<![\w$/])instant(?=[-_](?:${SQL_TABLE_WORDS})(?![a-z]))`,
      "g",
    ),
    to: "sidekick",
  },
  {
    id: "pg-setting",
    // 'instant.wal_msg_app_id', `instant.allow_system_catalog_app_attr_update`.
    re: new RegExp(
      String.raw`(?<![\w.$/-])instant(?=\.(?:${PG_SETTINGS.join("|")}))`,
      "g",
    ),
    to: "sidekick",
  },
  {
    id: "advisory-lock",
    // pg_advisory_xact_lock(hashtext('instant-config-bootstrap')).
    re: /(?<=["'])instant(?=-(?:config-bootstrap|system-catalog-migration)["'])/g,
    to: "sidekick",
  },
  {
    id: "dev-database",
    // localhost:5432/instant, postgresql://instant:pass@postgres:5432/instant,
    // POSTGRES_USER: instant, "pg_isready", "-U", "instant", psql -d instant.
    re: /(?<=:5432\/|postgresql:\/\/|^\s*POSTGRES_(?:USER|DB):\s+|"-U",\s*"|\spsql(?:\s+-h\s+\S+)?\s+-d\s+)instant(?![\w.-])/g,
    to: "sidekick",
  },
];

export const STACK_RULES = [
  {
    id: "stack-database",
    // ${POSTGRES_USER:-instant}, $${POSTGRES_DB:-instant}, and
    // POSTGRES_USER=instant in .env.example.
    re: /(?<=POSTGRES_(?:USER|DB):-)instant(?=\})|(?<=^POSTGRES_(?:USER|DB)=)instant(?=\s*$)/g,
    to: "sidekick",
  },
  {
    id: "stack-bucket",
    // instant-bucket, instant-backups.
    re: /(?<!\w|\w-)instant(?=-(?:bucket|backups)(?![\w-]))/g,
    to: "sidekick",
  },
  {
    id: "stack-name",
    // docker stack deploy -c - instant, and the services it names:
    // instant_postgres, instant_server.
    re: /(?<=docker stack deploy(?: -c \S+)+ )instant(?![\w-])|(?<![\w-])instant(?=_(?:postgres|server|storage|createbuckets|www|caddy)(?![\w-]))/g,
    to: "sidekick",
  },
];

function sqlRulesFor(file) {
  const f = toPosix(file);
  if (f.startsWith("self-hosting/")) return STACK_RULES;
  if (inServerNsDir(f) || isMigrationAfterRename(f)) return SQL_RULES;
  return [];
}

// ---------------------------------------------------------------------------
// Guards: internal keys that keep an old name wherever they appear, including
// in new upstream files. Only the matched text is protected (masked while the
// rules run), so other old names on the same line are still renamed or
// reported. The wire identifiers are renamed (WIRE_RULES), not guarded.

export const GUARDS = [];

const MASK_RE = /\u0000(\d+)\u0000/g;

/** Replace guarded spans with placeholders no rule can match. */
function mask(file, line) {
  const saved = [];
  let masked = line;
  for (const g of GUARDS) {
    if (g.skip?.(file)) continue;
    masked = masked.replace(g.re, (m) => {
      saved.push(m);
      return `\u0000${saved.length - 1}\u0000`;
    });
  }
  return {
    masked,
    unmask: (t) => t.replace(MASK_RE, (_m, n) => saved[Number(n)]),
  };
}

// ---------------------------------------------------------------------------
// Allowlist: specific lines in specific files that keep an old name. Matched
// by path and line content (not line number) so they survive upstream edits.
// Each entry is [path, regex, reason].

export const ALLOWLIST = [
  // The server refuses clients that report their versions under the old
  // package scope (2.0.x, from before 3.0).
  [
    "server/src/sidekick/reactive/session.clj",
    /^\(def old-package-scope "@instantdb\/"\)\s*$/,
    "refuses clients from before 3.0",
  ],
  // The benchmark checks that the old docs route is gone.
  [
    ".github/workflows/sidekick-self-hosted-bench.yml",
    /^\s+\/docs\/create-instant-app \/essays \\\s*$/,
    "old route expected to 404",
  ],
  // One-time migrations: the old names of what the clients store on users'
  // devices, read once to move the data to the new names (storage-name,
  // storage-dunder).
  [
    "client/packages/core/src/IndexedDBStorage.ts",
    /^const oldDbName = \(appId: string, v: number\) => `instant_\$\{appId\}_\$\{v\}`;\s*$/,
    "one-time migration: old IndexedDB name",
  ],
  [
    "client/packages/core/src/createRouteHandler.ts",
    /^const oldCookieName = \(appId: string\) => `instant_user_\$\{appId\}`;\s*$/,
    "one-time migration: old auth cookie",
  ],
  [
    "client/packages/core/src/utils/flags.ts",
    /^\s*const oldKey = '__instantLogging';\s*$/,
    "one-time migration: old debug flag",
  ],
  [
    "client/packages/react/src/next-ssr/getUserFromSidekickCookie.ts",
    /^\s*const oldName = 'instant_user_' \+ appId;\s*$/,
    "one-time migration: old auth cookie",
  ],
  [
    "client/packages/admin/src/index.ts",
    /^\s*const oldCookieName = 'instant_user_' \+ this\.config\.appId;\s*$/,
    "one-time migration: old auth cookie",
  ],
  [
    "client/packages/components/src/components/explorer/query-inspector.tsx",
    /^\s*const oldKey = key\.replace\(\/\^__sidekick:\/, '__instant:'\);\s*$/,
    "one-time migration: old explorer keys",
  ],
  [
    "client/packages/react-native/src/Storage.native.ts",
    /^\s*const old = new PrefixedKeys\(`instant_\$\{appId\}_\$\{version\}_\$\{dbName\}_`\);\s*$/,
    "one-time migration: old AsyncStorage keys",
  ],
  [
    "client/packages/react-native-mmkv/src/index.ts",
    /^\s*const oldId = `instant-\$\{appId\}-\$\{storeName\}`;\s*$/,
    "one-time migration: old MMKV instance",
  ],
  [
    "client/packages/expo-sqlite/src/index.ts",
    /^\s*const oldStoreName = `instant-\$\{appId\}-\$\{storeName\}`;\s*$/,
    "one-time migration: old Expo SQLite database",
  ],
  // The upgrade steps from before the SQL rename name the old database,
  // buckets and swarm stack (STACK_RULES would rename them).
  [
    "self-hosting/UPGRADE.md",
    /^`instant`, `instant`, `instant-bucket` and `instant-backups` to `sidekick`,|rc bucket remove --force local\/instant-bucket|docker service ps instant_server` shows no running task|docker service scale instant_server=0 instant_www=0|docker exec -i \$\(docker ps -q -f name=instant_postgres\)`|the defaults were `instant`, `instant`, `instant-bucket` and|^\s*`instant-backups`\), or do the rename first\.|use `instant_postgres` and `instant_server` instead|runs the `instant_(?:postgres|storage)` task|^\s*(?:pg|st)=\$\(docker ps -q -f name=instant_(?:postgres|storage)\)/,
    "upgrade steps that name the old names",
  ],
  // createbuckets stops when only a bucket with the old default name exists.
  ...[
    "docker-compose.yml",
    "docker-compose.with-caddy.yml",
    "docker-compose.local.yml",
    "swarm.yml",
  ].map((f) => [
    `self-hosting/${f}`,
    /^\s*if stale \$+S3_BUCKET instant-bucket \|\| stale \$+S3_APP_BACKUPS_BUCKET instant-backups; then /,
    "the old default bucket names, to stop on a stale deployment",
  ]),
];

// Keyed by the path a file has in SidekickDB: an entry written with a path
// PATH_RENAMES moves still protects the file at its new path, where the
// normalizer reads it (renamePath is a function declaration, so it is
// defined here).
export function allowlistByPath(entries) {
  const byPath = new Map();
  for (const [p, re, why] of entries) {
    const at = renamePath(p);
    if (!byPath.has(at)) byPath.set(at, []);
    byPath.get(at).push({ re, why });
  }
  return byPath;
}

const ALLOW_BY_PATH = allowlistByPath(ALLOWLIST);

export function lineIsProtected(file, line, byPath = ALLOW_BY_PATH) {
  for (const a of byPath.get(renamePath(file)) || [])
    if (a.re.test(line)) return a.why;
  return null;
}

// ---------------------------------------------------------------------------
// Rewrite rules. Applied in order to each unprotected line. Every rule's
// output must not match any rule again (idempotency); the tests check this.

const VERSION = String.raw`(@[\w.^~*<>=-]+)?`;

// Top-level commands of the CLI (client/packages/cli/src/index.ts) and
// common flags. `instant-cli <one of these>` is a command invocation.
export const CLI_SUBCOMMANDS = [
  "init",
  "init-without-files",
  "auth",
  "app",
  "webhook",
  "webhooks",
  "backup",
  "login",
  "logout",
  "info",
  "explorer",
  "push",
  "pull",
  "claim",
  "query",
  "upload",
  "genpy",
  "whoami",
  "--help",
  "-h",
  "--version",
  "-v",
];
// Something that is not part of a longer identifier or path.
const END = String.raw`(?![\w/-])`;

function scopedReplacer(_m, escaped, name) {
  if (!SCOPED.has(name)) return _m;
  return `@sidekickdb${escaped}${name}`;
}

// Wire identifiers: header names, the CLI's and the server's User-Agents, the
// cross-tab channel, the session `versions` keys, the webhook signature error,
// the X-Sidekick-Source values in the server's docstring and the keys of a
// refresh-ok computation (SideQL rename, step 2). The server reads
// and sends only the SidekickDB names and the clients send and verify only
// those, so both sides must be renamed. These rules also run in WIRE_DIRS,
// which are otherwise excluded; there they run with the environment-variable
// rule, the server namespace rules and the path references, nothing else.

// Header suffixes after `X-Instant-` and after `Instant-`.
const WIRE_X_HEADERS = [
  "source",
  "version",
  "command",
  "metadata",
  "server-hostname",
  "server-port",
];
const WIRE_HEADERS = [
  "signature",
  "core-version",
  "admin-version",
  "platform-version",
  "cli-version",
];

// Keeps the letter case of the old word: Instant, instant, INSTANT.
function sidekickCase(word) {
  if (word === word.toUpperCase()) return "SIDEKICK";
  return word[0] === word[0].toUpperCase() ? "Sidekick" : "sidekick";
}

export const WIRE_DIRS = ["server/"];

export function inWireDir(file) {
  const f = toPosix(file);
  return (
    WIRE_DIRS.some((d) => f.startsWith(d)) &&
    !f.startsWith("server/resources/migrations/")
  );
}

const WIRE_RULES = [
  {
    id: "wire-article",
    // "an Instant-Signature header" becomes "a Sidekick-Signature header",
    // also before the other Instant-* headers.
    re: new RegExp(
      String.raw`\b([Aa])n(\s+\`?)(?=instant-(?:${WIRE_HEADERS.join("|")})(?![\w-]))`,
      "gi",
    ),
    to: "$1$2",
  },
  {
    id: "wire-header",
    // X-Instant-Source, x-instant-version, Instant-Signature,
    // instant-core-version, ... in any letter case.
    re: /(?<![\w-])(x-)?(instant)(-[a-z]+(?:-[a-z]+)?)(?![\w-])/gi,
    to: (m, x, word, rest) =>
      (x ? WIRE_X_HEADERS : WIRE_HEADERS).includes(rest.slice(1).toLowerCase())
        ? `${x || ""}${sidekickCase(word)}${rest}`
        : m,
  },
  {
    id: "wire-user-agent",
    // The server's User-Agent toward webhook receivers and OAuth providers.
    re: /(["'`])InstantDB (Webhook Sender|OAuth)\1/g,
    to: "$1SidekickDB $2$1",
  },
  {
    id: "signature-message",
    // The webhooks package's error for a signature that does not verify.
    re: /\bInstant Signature did not validate\b/g,
    to: "Sidekick Signature did not validate",
  },
  {
    id: "source-values-doc",
    // The X-Sidekick-Source values listed in the server's docstring.
    re: /\be\.g: instant-cli, create-instant-app\b/g,
    to: "e.g: sidekick-cli, create-sidekick-app",
    // Upstream's path or SidekickDB's (PATH_RENAMES): a sync normalizes both.
    only: (file) => renamePath(file) === "server/src/sidekick/util/posthog.clj",
  },
  {
    id: "wire-source-cli",
    // The CLI's X-Sidekick-Source value (create-instant-app is renamed by
    // "create-app" like everywhere else).
    re: /((['"`])x-sidekick-source\2\s*[:,]\s*)(['"`])instant-cli\3/gi,
    to: "$1$3sidekick-cli$3",
  },
  {
    id: "cli-user-agent",
    // User-Agent `instant-cli/<version>`.
    re: /\binstant-cli\/(?=\$\{|\d|<)/g,
    to: "sidekick-cli/",
  },
  {
    id: "broadcast-channel",
    // Cross-tab runtime channel name.
    re: /(BroadcastChannel\(\s*)(['"`])@instantdb\2(\s*\))/g,
    to: "$1$2@sidekickdb$2$3",
  },
  {
    id: "config-app-key",
    // The key of the config app's id in the /dash response, read by the
    // dashboard's deployment settings page.
    re: /\binstant_config_app_id\b/g,
    to: "sidekick_config_app_id",
  },
  {
    id: "sender-verification-key",
    // The server's own verification of a custom sender in the
    // sender-verification response, {:instant {:verified? ...}}, is under
    // "server" (the provider's is under "verification"), for the server, the
    // dashboard and the CLI.
    re: /:instant(?= \{:verified\?)|(?<=\?\.|\.)instant(?=\??\.?\[['"]verified\?['"]\])|\binstant(?=\??: \{ ?['"]verified\?['"])/g,
    to: (m) => (m.startsWith(":") ? ":server" : "server"),
  },
  {
    id: "sender-verification-schema",
    re: /^(\s*)instant(: Schema\.Struct\(\{)/,
    to: "$1server$2",
    only: (file) => file === "client/packages/cli/src/lib/email.ts",
  },
  {
    id: "session-key",
    // The server's session `versions` keys, (keyword "@instantdb/core") and
    // {"@instantdb/react": ...}. In client code "scoped-package" renames them.
    re: /"@instantdb\/([a-z0-9]+(?:-[a-z0-9]+)*)"/g,
    to: (m, name) => (SCOPED.has(name) ? `"@sidekickdb/${name}"` : m),
    only: (file) => /^server\/(?:src|test)\/.*\.clj$/.test(file),
  },
  {
    id: "oauth-url-params",
    // The query parameters of the OAuth redirect that the server adds and
    // the client reads back (core's Reactor.js).
    re: /(?<![A-Za-z0-9])_instant_(oauth_redirect|extra_fields_id)\b/g,
    to: "_sidekick_$1",
  },
  // SideQL rename, step 2: the keys of the computations in a refresh-ok
  // message (instaql-query, instaql-query-hash, instaql-result,
  // instaql-topic?), where the clients read them. In server/, where the
  // server builds and reads them, "sideql-names" (SERVER_TEXT_RULES, step 3)
  // renames them with every other spelling.
  {
    id: "sideql-wire-key",
    // core's Reactor.js and its test, the admin SDK's subscribe.ts.
    re: /(['"])instaql-(query|query-hash|result|topic\?)\1/g,
    to: "$1sideql-$2$1",
  },
  {
    id: "sideql-wire-doc",
    // The docstring of core's extractTriples, which reads instaql-result.
    re: /\b([Ii])nstaql-result\b/g,
    to: (_m, i) => `${i === "I" ? "S" : "s"}ideql-result`,
    only: (file) =>
      renamePath(file) === "client/packages/core/src/model/sideqlResult.js",
  },
];

// Where an identifier, route or global the rules below would rename is not
// ours: inside a URL, under another package's scope, on a line that imports
// from another package, in a style sheet, or (for the global) next to a
// variable of the same name. The rules leave such a match and scanLeftovers
// reports it ("foreign-name"), for a person to decide. Returns the reason,
// or null.
const SDK_IDENTIFIER_RE = /(?<![\w$])(?!__)[\w$]*?[Ii]nstant(?=[A-Z])[\w$]*/g;
const UMD_GLOBAL_RE =
  /(?<=\bname:\s*(['"]))instant(?=\1)|(?<![\w$.'"-])instant(?=\.init\()|(?<=\}\s*=\s*)instant(?=;)|(?<=\bwindow\.)instant(?![\w$.])/g;
const STARTER_ROUTE_RE = /(?<![\w-])api\/instant(?=-webhook\b|(?![\w-]))/g;

const renameSdkIdentifier = (m) =>
  m === "InstantDB"
    ? m
    : m.replace(/([Ii])nstant(?=[A-Z])/g, (_w, i) =>
        i === "I" ? "Sidekick" : "sidekick",
      );

// Relative paths, our packages, and the path aliases of the repository's
// tsconfig files (@/, @lib/, ~/, $lib, $app) and Node's # imports.
const LOCAL_MODULE = /^(?:\.|\/|@sidekickdb\/|@\/|@lib\/|~\/|\$|#)/;

// A module specifier is local when it is one of the above, or one of our
// packages under upstream's names (@instantdb/<ours>, instant-cli), which the
// package rules rename on the same line: the name context and the leftover
// scan then agree whether they read the text before or after the rename.
export function isLocalModule(from) {
  if (LOCAL_MODULE.test(from)) return true;
  const scoped = from.match(/^@instantdb\/([a-z0-9]+(?:-[a-z0-9]+)*)/);
  if (scoped) return SCOPED.has(scoped[1]);
  return /^instant-cli(?:\/|$)/.test(from);
}

// The identifiers "sdk-identifier" and "sdk-identifier-end" rename: every
// one in the tree when the rule was written. A name is also SidekickDB's in
// a file that defines it or imports it from a local module or @sidekickdb/*.
// Any other name that matches is left and reported ("foreign-name"); when a
// sync brings a new SDK identifier, add it here and normalize again.
export const SDK_IDENTIFIERS = [
  "_instantStream", "addInstantLibs", "ApiInstantRoute",
  "ApiInstantRouteImport", "apiSchemaToInstantSchemaDef", "ConnectToInstant",
  "createInstantRouteHandler", "dbAttrToInstantDBAttr",
  "displayInstantStandardError", "ensureInstantStream",
  "exchangedForInstantCode", "getInstantAliases", "getInstantModuleName",
  "getUnverifiedUserFromInstantCookie", "getUserFromInstantCookie",
  "globalInstantCoreStore", "IInstantDatabase", "initGlobalInstantCoreStore",
  "InstantAdminDatabase", "InstantAPIAppDetails", "InstantAPICreateAppBody",
  "InstantAPICreateAppResponse", "InstantAPICreateTemporaryAppBody",
  "InstantAPICreateTemporaryAppResponse", "InstantAPIDeleteAppResponse",
  "InstantAPIError", "InstantAPIGetAppPermsResponse",
  "InstantAPIGetAppResponse", "InstantAPIGetAppSchemaResponse",
  "InstantAPIListAppsResponse", "InstantAPIListOrgsResponse",
  "InstantAPIOrgDetails", "InstantAPIPlanSchemaPushResponse",
  "InstantAPIPlatformSchema", "InstantAPIPushPermsBody",
  "InstantAPIPushPermsResponse", "InstantAPISchemaPlanAddAttrStep",
  "InstantAPISchemaPlanCheckDataTypeStep",
  "InstantAPISchemaPlanDeleteAttrStep", "InstantAPISchemaPlanIndexStep",
  "InstantAPISchemaPlanRemoveDataTypeStep",
  "InstantAPISchemaPlanRemoveIndexStep",
  "InstantAPISchemaPlanRemoveRequiredStep",
  "InstantAPISchemaPlanRemoveUniqueStep", "InstantAPISchemaPlanRequiredStep",
  "InstantAPISchemaPlanStep", "InstantAPISchemaPlanUniqueStep",
  "InstantAPISchemaPlanUpdateAttrStep", "InstantAPISchemaPushAddAttrStep",
  "InstantAPISchemaPushBody", "InstantAPISchemaPushCheckDataTypeStep",
  "InstantAPISchemaPushIndexStep", "InstantAPISchemaPushRemoveDataTypeStep",
  "InstantAPISchemaPushRemoveIndexStep",
  "InstantAPISchemaPushRemoveRequiredStep",
  "InstantAPISchemaPushRemoveUniqueStep", "InstantAPISchemaPushRequiredStep",
  "InstantAPISchemaPushResponse", "InstantAPISchemaPushStep",
  "InstantAPISchemaPushUniqueStep", "InstantAPISchemaPushUpdateAttrStep",
  "InstantAPITokenInfoResponse", "InstantAPIUpdateAppBody",
  "InstantAPIUpdateAppResponse", "InstantApp", "InstantAppBackup",
  "InstantAppBackupJob", "instantAppId", "InstantAppInvite",
  "instantBackendOrigin", "InstantBackgroundSchemaAddIndexJob",
  "InstantBackgroundSchemaAddRequiredJob",
  "InstantBackgroundSchemaAddUniqueJob", "InstantBackgroundSchemaBaseJob",
  "InstantBackgroundSchemaBaseJobWithInvalidTriples",
  "InstantBackgroundSchemaCheckDataTypeJob", "InstantBackgroundSchemaJob",
  "InstantBackgroundSchemaRemoveDataTypeJob",
  "InstantBackgroundSchemaRemoveIndexJob",
  "InstantBackgroundSchemaRemoveRequiredJob",
  "InstantBackgroundSchemaRemoveUniqueJob", "InstantChatTransport",
  "instantCode", "instantConfig", "InstantConfig", "instantConfigContents",
  "InstantConfigDb", "InstantConfigFilled", "InstantConfigSettings",
  "InstantConfigSettingsContent", "instantConfigWithDefaults",
  "InstantCoreDatabase", "instantDashOrigin", "InstantDBAttr",
  "InstantDBAttrOnDelete", "InstantDBCheckedDataType", "InstantDBIdent",
  "InstantDBInferredType", "InstantDBOAuthAccessToken", "instantEnabled",
  "InstantEntity", "instantError", "InstantError", "InstantFile",
  "InstantGraph", "InstantHttp", "InstantHttpAuthed", "InstantHttpAuthedLive",
  "InstantHttpError", "InstantHttpLayer", "InstantHttpLive", "instantId",
  "InstantIndexingJob", "InstantIndexingJobInvalidTriple", "InstantIssue",
  "InstantIssueBody", "instantLogs", "InstantMember", "InstantMemberInvite",
  "instantModuleName", "InstantNextDatabase", "InstantOAuthError",
  "InstantObject", "instantOrigin", "InstantPlatformApi", "InstantProvider",
  "instantQuery", "InstantQuery", "InstantQueryResult", "instantReact",
  "InstantReactAbstractDatabase", "InstantReactClient",
  "InstantReactNativeDatabase", "InstantReactRoom", "InstantReactWebDatabase",
  "InstantReadableStream", "InstantRouteHandlerBody",
  "InstantRouteHandlerPayloadByType", "InstantRouteHandlerType",
  "InstantRules", "InstantRulesAllowBlock", "InstantRulesAttrsAllowBlock",
  "InstantRulesEntityBlock", "InstantRulesRateLimit",
  "InstantRulesRateLimitLimit", "InstantRulesRateLimitRefill",
  "InstantRulesRateLimitRefillType", "InstantRulesRateLimits", "InstantSchema",
  "InstantSchemaDatabase", "InstantSchemaDef", "InstantSolidDatabase",
  "instantSolidjs", "InstantSolidRoom", "instantStream", "InstantStream",
  "instantStreamEnabled", "instantStreamTransport", "InstantSuspenseProvider",
  "InstantSuspenseProviderProps", "InstantSvelteDatabase", "InstantSvelteRoom",
  "instantToAppLines", "instantToken", "instantTokenEnt",
  "instantTokenExpiresAt", "instantTokenId", "instantTokens",
  "instantTokensClient", "InstantTopics", "instantTransport", "InstantTx",
  "InstantTypicalHttpErrorResponse", "InstantTypingIndicator",
  "InstantUnknownSchema", "InstantUnknownSchemaDef", "instantUserMiddleware",
  "instantVerified", "InstantVueDatabase", "InstantVueRoom", "InstantWebhook",
  "InstantWebhookAction", "InstantWebhookAttempt", "InstantWebhookEvent",
  "InstantWebhookEventsPage", "InstantWebhookEventStatus",
  "InstantWebhookPayload", "InstantWebhookPayloadAction",
  "InstantWebhookPayloadRecord", "InstantWebhookStatus",
  "InstantWritableStream", "mcpRefreshTokensInstantToken",
  "mcpTokensInstantToken", "messageFromInstantError", "readInstantConfigFile",
  "registerInstantStream", "runCreateInstantApp",
  "schemaTypescriptFileToInstantSchema", "setInstantEnabled",
  "setInstantStreamEnabled", "setInstantWarningsEnabled", "setupInstantStream",
  "showInstantLines", "signInToInstantWithClerkToken",
  "startInstantOAuthClientOnlyFlow", "useInstantQuery", "useInstantSender",
  "useInstantSuspenseQuery",
  // Renamed by hand before this rule (the Stripe examples' metadata key),
  // and upstream's GitHub star count in the site, deleted in SidekickDB: so
  // that a sync renames them quietly instead of reporting them.
  "instantUserId",
  "instantRepo",
];
const SDK_NAMES = new Set(SDK_IDENTIFIERS);

const NAME_TOKEN = /[\w$]*[Ii]nstant[\w$]*/g;
const IMPORT_STATEMENT =
  /\b(?:import|export)\s+(?:type\s+)?([^'"`;]*?)\s+from\s*(['"])([^'"]+)\2|\b(?:const|let|var)\s+([^=;]+?)\s*=\s*require\(\s*(['"])([^'"]+)\5\s*\)/g;
const DEFINITION =
  /\b(?:class|function\*?|const|let|var|type|interface|enum|namespace)\s+([\w$]+)/g;

/**
 * Which names with the word in them a file makes SidekickDB's (defines, or
 * imports from a local module or @sidekickdb/*) and which it binds from
 * another package. Reads the whole text, so a multi-line import counts.
 */
// The code in a file where a definition counts: code files without their
// comments, the fenced code blocks of Markdown, nothing in other files.
function definitionSource(file, text) {
  if (CODE_EXT.test(file))
    return text
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/(^|[^:\\'"`])\/\/[^\n]*/g, "$1");
  if (/\.mdx?$/.test(file))
    return [...text.matchAll(/^\s*(```|~~~)[^\n]*\n([\s\S]*?)^\s*\1/gm)]
      .map((m) => m[2])
      .join("\n");
  return "";
}

export function sdkNameContext(text, file = "a.ts") {
  const ours = new Set();
  const foreign = new Map();
  for (const m of text.matchAll(IMPORT_STATEMENT)) {
    const bindings = m[1] ?? m[4];
    const from = m[3] ?? m[6];
    for (const [t] of bindings.matchAll(NAME_TOKEN))
      if (isLocalModule(from)) ours.add(t);
      else foreign.set(t, from);
  }
  for (const m of definitionSource(file, text).matchAll(DEFINITION))
    if (/[Ii]nstant/.test(m[1])) ours.add(m[1]);
  return { ours, foreign };
}

// The context of the file normalizeText or scanLeftovers is working on.
let NAMES = { ours: new Set(), foreign: new Map() };
const IMPORT_FROM =
  /\b(?:from|import|require\s*\(|import\s*\(|vi\.mock\s*\(|jest\.mock\s*\()\s*(['"`])([^'"`]+)\1/g;

export function foreignNameContext(file, line, at, rule, token) {
  if (/\.(?:css|scss|sass|less)$/.test(file)) return "a style sheet";
  const tail = line.slice(0, at).match(LINK_TAIL)[0];
  if (/:\/\//.test(tail) || /^[\w-]+(?:\.[\w-]+)+\//.test(tail)) return "a URL";
  if (/@(?!sidekickdb\/)[\w-]+\/[\w./-]*$/.test(tail))
    return "another package's scope";
  for (const m of line.matchAll(IMPORT_FROM))
    if (!isLocalModule(m[2])) return `a line that imports from '${m[2]}'`;
  if (rule === "sdk-identifier" || rule === "sdk-identifier-end") {
    if (NAMES.foreign.has(token))
      return `a name imported from '${NAMES.foreign.get(token)}'`;
    if (line[at - 1] === "-" || line[at + token.length] === "-")
      return "a hyphenated name (a CSS class?)";
    if (line[at - 1] === "." && !SDK_NAMES.has(token))
      return "a member of another object";
    if (!SDK_NAMES.has(token) && !NAMES.ours.has(token))
      return "a name that is not one of SidekickDB's identifiers (SDK_IDENTIFIERS in rename.mjs, or defined or imported from a local module in the file)";
  }
  if (
    rule === "umd-global" &&
    /\b(?:const|let|var|function|class)\s+instant\b|\bimport\s+(?:\*\s+as\s+)?instant\b|[(,]\s*instant\s*[,)]/.test(
      line,
    )
  )
    return "a line with a variable named instant";
  return null;
}

/** A replacement that leaves a match in a foreign context alone. */
function unlessForeign(id, to) {
  return (file) =>
    (m, ...args) =>
      foreignNameContext(file, args.at(-1), args.at(-2), id, m) ? m : to(m);
}

// The rest of the old name in the client packages' text (and one component
// of the site), one exact phrase or name per entry so a new upstream
// sentence is reported, not guessed at: the product named in comments, docs
// comments and READMEs, sample names, test data, the CLI's login-token
// directory, the MCP binary, the devtool's CSS classes and the date
// parsers' names.
const inPackages = (file) => file.startsWith("client/packages/");
const onlyFile = (name) => (file) => file === name;

// Phrase -> replacement, matched as written (case included).
export const CLIENT_PROSE = {
  "This uses Instant's built-in email provider":
    "This uses the server's built-in email provider",
  "Get instant user from Request": "Get the SidekickDB user from a Request",
  "registered it with Instant": "registered it with SidekickDB",
  "connection status changes to Instant": "connection status changes to SidekickDB",
  "values for Instant route handler": "values for SidekickDB route handler",
  "for Instant's first-party route handler":
    "for SidekickDB's first-party route handler",
  "`id`, Instant will default to": "`id`, SidekickDB will default to",
  "Whether Instant will currently deliver":
    "Whether the server will currently deliver",
  "Where Instant POSTs": "Where the server POSTs",
  "endpoint that Instant POSTs to": "endpoint that the server POSTs to",
  "Instant disables the webhook": "the server disables the webhook",
  "endpoint Instant will POST events to": "endpoint the server will POST events to",
  "signing keys from instant,": "signing keys from the server,",
  "webhook requests from Instant,": "webhook requests from the server,",
  "Base URL for the Instant API.": "Base URL for the SidekickDB API.",
  "Fetches Instant's JWK set": "Fetches the server's JWK set",
  "and let Instant retry the event": "and let the server retry the event",
  "for Instant's webhook body shape": "for SidekickDB's webhook body shape",
  "access the Instant platform API": "access the SidekickDB platform API",
  "on the Instant dashboard.": "on the SidekickDB dashboard.",
  "from the Instant dashboard.": "from the SidekickDB dashboard.",
  "drives InstantDB’s browser-only": "drives SidekickDB’s browser-only",
  "Connect to Instant</button>": "Connect to SidekickDB</button>",
  "for modifying InstantDB": "for modifying SidekickDB",
  "a format the InstantDB platform": "a format the SidekickDB platform",
  "the instant API schema format": "the SidekickDB API schema format",
  "the underlying instant connection": "the underlying SidekickDB connection",
  "searching for instant sdk": "searching for SidekickDB sdk",
  "known instant error shape": "known SidekickDB error shape",
  "is the default instant-owned email": "is the server's default email",
  "<title>Instant Core ": "<title>SidekickDB Core ",
  "<title>Instant React ": "<title>SidekickDB React ",
  "describe('Instant origins'": "describe('SidekickDB origins'",
  "Updates instantly": "Updates in real time",
  // The English word in two book descriptions of the test data.
  "The instant Wall Street Journal": "The immediate Wall Street Journal",
  "came to me in an instant,": "came to me in a moment,",
  // Upstream's pull request in a comment, without its repository's address.
  "// https://github.com/instantdb/instant/pull/505": "// upstream pull request #505",
};

export const CLIENT_TEXT_RULES = [
  {
    id: "client-prose",
    re: new RegExp(Object.keys(CLIENT_PROSE).map(escapeRe).join("|"), "g"),
    to: (m) => CLIENT_PROSE[m],
    only: inPackages,
  },
  {
    id: "private-link",
    // A link to upstream's private repository in core's store.ts: the
    // comment around it explains the case.
    re: /^\s*\/\/ See: https:\/\/github\.com\/jsventures\/instant-local\/pull\/132 for details\.\r?\n/g,
    to: "",
    only: inPackages,
  },
  {
    id: "sample-name",
    // Names in READMEs and docs comments: my-sidekick-app-id,
    // sidekick-rn-demo, oauth/sidekick/redirect, /webhooks/sidekick,
    // @Post('sidekick'), https://example.com/sidekick.
    re: /(?<=my-)instant(?=-app-id(?![\w-]))|(?<![\w-])instant(?=-rn-demo(?![\w-]))|(?<=oauth\/)instant(?=\/redirect(?![\w-]))|(?<=\/webhooks\/)instant(?=['"])|(?<=@Post\(['"])instant(?=['"]\))|(?<=https:\/\/example\.com\/)instant(?=['"])/g,
    to: "sidekick",
    only: inPackages,
  },
  {
    id: "sample-import-map",
    // The import-map key of react's standalone ESM example.
    re: /(?<=["'])@instant\/(?=react["'])/g,
    to: "@sidekickdb/",
    only: inPackages,
  },
  {
    id: "test-host",
    // Test hosts: instant.example, api.instant.example, dash.instant.example.
    re: /(?<=[/.'"`])instant(?=\.example(?![\w-]))/g,
    to: "sidekick",
    only: inPackages,
  },
  {
    id: "test-origin",
    // The Vercel project, Netlify site and custom scheme in the CLI's
    // origin tests.
    re: /(?<=['" ])instant(?=-(?:preview|netlify)['"]|:\/\/|'\])/g,
    to: "sidekick",
    only: onlyFile("client/packages/cli/__tests__/authOriginManagement.test.ts"),
  },
  {
    id: "cli-token-dir",
    // The directory the CLI keeps its login tokens in (env-paths).
    re: /(?<=envPaths\(['"])instantdb-prod(?=['"]\))/g,
    to: "sidekick",
    only: inPackages,
  },
  {
    id: "mcp-bin",
    // The MCP server's binary.
    re: /(?<=")instant-mcp(?=")/g,
    to: "sidekick-mcp",
    only: onlyFile("client/packages/mcp/package.json"),
  },
  {
    id: "devtool-class",
    // The devtool's CSS classes (sidekick-devtool-iframe, -toggler,
    // -container).
    re: /(?<=['"])instant(?=-devtool-)/g,
    to: "sidekick",
    only: inPackages,
  },
  {
    id: "date-parser",
    // core's date parsers return a Date: *ToInstant -> *ToDate, the local
    // `instant` -> `date`.
    re: /(?<=[a-z0-9])ToInstant(?![\w$])|(?<![\w$.])instant(?![\w$])/g,
    to: (m) => (m === "instant" ? "date" : "ToDate"),
    only: onlyFile("client/packages/core/src/utils/dates.ts"),
  },
  {
    id: "diagram-phase",
    // The animation phases of the site's architecture diagram.
    re: /(?<=['`])instant(?=['-])|(?<=show)Instant(?![\w$])/g,
    to: (m) => (m === "Instant" ? "Sidekick" : "sidekick"),
    only: onlyFile(
      "client/www/components/product/database/ArchDiagramAnimated.tsx",
    ),
  },
];

// Upstream's tagline and upstream's people in shipped text, one exact
// phrase per rule: the agent rules' "(Modern Firebase)", the SDK's fallback
// error text, and the example user in the docs, the site's terminal prompt
// and the admin SDK's docs comment, who is the persona Ava of the landing
// demos.
export const BRAND_TEXT_RULES = [
  {
    id: "upstream-tagline",
    re: /(?<=client-side database) \(Modern Firebase\)(?= with )/g,
    to: "",
  },
  {
    id: "upstream-people",
    re: /(?<='Uh-oh, something went wrong\. )Ping Joe & Stopa\.(?=')/g,
    to: "Please try again.",
    only: inPackages,
  },
  {
    id: "upstream-people-docs",
    re: /(?<=nickname: ')nezaj(?=')/g,
    to: "ava",
    only: (file) => file.startsWith("client/www/app/docs/"),
  },
  {
    id: "upstream-people-prompt",
    re: /(?<=\{ text: ')nezaj(?=', color: )/g,
    to: "ava",
    only: onlyFile("client/www/components/product/database/CLIPushCard.tsx"),
  },
  {
    id: "upstream-people-email",
    re: /(?<=db\.asUser\(\{email: ")stopa(?=@example\.com"\}\))/g,
    to: "ava",
    only: onlyFile("client/packages/admin/src/index.ts"),
  },
];

// SideQL rename, steps 4 and 5 (UPSTREAM.md, "SideQL rename"): the names
// of the query and transaction languages and of the example app outside
// server/ (step 3's).
const SIDEQL_PATHS = [
  // Step 4: the client packages, the sandbox, the dashboard's code, the
  // client agent rules, the starters and the benchmark harness.
  "client/packages/",
  "client/sandbox/",
  "client/www/lib/",
  "client/www/components/",
  "client/www/pages/",
  "client/dev-llm-rules.md",
  "examples/",
  "scripts/bench/",
  // Step 5: the docs pages and product pages, the docs navigation, the
  // site's tests and the README.
  "client/www/app/",
  "client/www/data/",
  "client/www/__tests__/",
  "README.md",
];

export function inSideqlScope(file) {
  return inList(SIDEQL_PATHS, toPosix(file));
}

// The names "sideql-identifier" renames: every exported type with the name
// in front in the tree when the rule was written. Another one (a type
// upstream adds) is left and reported ("sideql-name"): add it here and to
// the table of renamed exports in UPSTREAM.md, so the upgrade notes name it.
export const SIDEQL_IDENTIFIERS = [
  "InstaQLEntity", "InstaQLEntitySubquery", "InstaQLEntitySubqueryResult",
  "InstaQLFields", "InstaQLLifecycleState", "InstaQLOptions", "InstaQLParams",
  "InstaQLQueryEntityLinksResult", "InstaQLQueryEntityResult",
  "InstaQLQueryParams", "InstaQLQueryResult", "InstaQLQuerySubqueryParams",
  "InstaQLResponse", "InstaQLResult", "InstaQLSubqueryParams",
  "InstaQLSubscriptionState",
  // Upstream's about page, deleted in SidekickDB (removed-site-pages): so
  // that a sync renames them quietly instead of reporting them.
  "InstaMLCode", "InstaMLDemo",
];
const SIDEQL_NAMES = new Set(SIDEQL_IDENTIFIERS);
const SIDEQL_IDENTIFIER_RE = /(?<![\w$])Insta(?:QL|ML)(?=[A-Z])[\w$]*/g;

export const SIDEQL_CLIENT_RULES = [
  {
    id: "sideql-article",
    // "an InstaQL query" -> "a SideQL query", "an instaql op" -> "a sideql op".
    re: /(?<![\w$])([Aa])n (?=`?[Ii]nsta(?:QL|ML|ql|ml|tx|Reddit))/g,
    to: "$1 ",
    only: inSideqlScope,
  },
  {
    id: "sideql-identifier",
    re: SIDEQL_IDENTIFIER_RE,
    to: (m) => (SIDEQL_NAMES.has(m) ? `Side${m.slice(5)}` : m),
    only: inSideqlScope,
  },
  {
    id: "sideql-word",
    // Every other spelling, also inside a longer name: InstaQL, InstaML,
    // instaql, Instaql (opToInstaqlOp), instaml, instatx, InstaReddit, the
    // module names (./instaql.ts, instatx.d.ts) and the docs links
    // (/docs/instaql, /docs/instaml.md).
    re: /([Ii])nsta(?:(QL|ML)(?![A-Z])|(ql|ml|tx|Reddit))/g,
    to: (_m, i, upper, lower) => `${i === "I" ? "S" : "s"}ide${upper ?? lower}`,
    only: inSideqlScope,
  },
];

// A rule that moves a link's host to SidekickDB's goes here or in
// PACKAGE_JSON_RULES, never after PATH_RULES (see there).
const COMMON_RULES = [
  {
    id: "scoped-package",
    // @instantdb/<name>, also the regex-escaped form @instantdb\/<name>.
    re: /@instantdb(\\?\/)([a-z0-9]+(?:-[a-z0-9]+)*)/g,
    to: scopedReplacer,
  },
  // node_modules/@instantdb/<pkg> is handled by "scoped-package" above,
  // which knows which packages are ours. The bare scope directory
  // (node_modules/@instantdb) is ambiguous, because it can also hold
  // upstream's published packages, so it is reported, not rewritten.
  {
    id: "cli-runner-pkg",
    // pnpm dlx / pnpx / bunx need the binary name because the package
    // ships two binaries (see PR #7).
    re: new RegExp(
      String.raw`\b(pnpm dlx|pnpx|bunx|bun x)\s+instant-cli${VERSION}${END}`,
      "g",
    ),
    to: (_m, runner, ver) =>
      `${runner} --package=@sidekickdb/cli${ver || ""} sidekick-cli`,
  },
  {
    id: "cli-runner-npx",
    re: new RegExp(
      String.raw`\b(npx|npm exec|npm x)((?:\s+(?:-y|--yes))?)\s+instant-cli${VERSION}${END}`,
      "g",
    ),
    to: (_m, runner, flags, ver) =>
      `${runner}${flags} @sidekickdb/cli${ver || ""}`,
  },
  {
    id: "cli-local-bin",
    // Runs or locates an already-installed binary.
    re: new RegExp(
      String.raw`\b(pnpm exec|yarn exec|bun run|which|command -v)\s+instant-cli${END}`,
      "g",
    ),
    to: "$1 sidekick-cli",
  },
  {
    id: "cli-subcommand",
    // `instant-cli <subcommand>` in help text, hints and docs names the
    // installed command. Runner forms were handled by the rules above.
    re: new RegExp(
      String.raw`(?<![\w@/.=-])instant-cli(?= (?:${CLI_SUBCOMMANDS.join("|")})(?![\w-]))`,
      "g",
    ),
    // Docs, the dashboard and examples address users who do not have the
    // binary installed, so they get the npx form (as PR #7 did there).
    to: (file) =>
      USER_FACING.test(file) ? "npx @sidekickdb/cli" : "sidekick-cli",
    perFile: true,
  },
  {
    id: "cli-program-name",
    re: /(\.name\(\s*)(['"])instant-cli\2/g,
    to: "$1$2sidekick-cli$2",
  },
  {
    id: "tmpdir-prefix",
    // Temp-directory name prefixes in tests.
    re: /(tmpdir\(\),\s*['"`])(instant-cli|create-instant-app)-/g,
    to: (_m, pre, name) =>
      `${pre}${name === "instant-cli" ? "sidekick-cli" : "create-sidekick-app"}-`,
  },
  {
    id: "scope-path-segment",
    // join(dir, 'node_modules', '@instantdb', 'react'): only when the next
    // segment is one of our packages. Third-party and unknown packages are
    // left alone (unknown ones are reported as leftovers).
    re: /((['"])node_modules\2,\s*)(['"])@instantdb\3(\s*,\s*)(['"])([a-z0-9]+(?:-[a-z0-9]+)*)\5/g,
    to: (m, pre, _q1, q, sep, q2, name) =>
      SCOPED.has(name) ? `${pre}${q}@sidekickdb${q}${sep}${q2}${name}${q2}` : m,
  },
  {
    id: "cli-install",
    // Installing, linking or removing the package by name.
    re: new RegExp(
      String.raw`\b(npm (?:i|install|add|uninstall|remove|rm|link|unlink)|pnpm (?:add|i|install|remove|rm|link|unlink)|yarn (?:add|remove|global add|global remove)|bun (?:add|i|install|remove|rm))((?:\s+--?[\w-]+)*)\s+instant-cli${VERSION}${END}`,
      "g",
    ),
    to: (_m, cmd, flags, ver) => `${cmd}${flags} @sidekickdb/cli${ver || ""}`,
  },
  {
    id: "cli-turbo-filter",
    re: new RegExp(
      String.raw`(--filter[= ]|turbo prune )(['"]?)instant-cli${END}`,
      "g",
    ),
    to: "$1$2@sidekickdb/cli",
  },
  {
    id: "cli-module-specifier",
    // import ... from 'instant-cli/ui', import('instant-cli'), require(...)
    re: /(\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+|\b(?:vi|jest)\.mock\(\s*)(['"])instant-cli((?:\/(?!new\/)[^'"]*)?)\2/g,
    to: "$1$2@sidekickdb/cli$3$2",
  },
  {
    id: "cli-registry-url",
    re: new RegExp(
      String.raw`((?:npmjs\.com\/package|unpkg\.com|cdn\.jsdelivr\.net\/npm|img\.shields\.io\/npm\/v)\/)instant-cli${END}`,
      "g",
    ),
    to: "$1@sidekickdb/cli",
  },
  {
    id: "create-app-runner",
    // npm create instant-app / pnpm create instant-app / npm init instant-app
    re: /\b(npm|pnpm|yarn|bun) (create|init) instant-app\b/g,
    to: "$1 $2 sidekick-app",
  },
  {
    id: "storage-name",
    // Names the clients keep data under on users' devices: the IndexedDB
    // database and AsyncStorage keys (instant_${...}), the MMKV and Expo
    // SQLite stores (instant-${...}) and the auth cookie (instant_user_...).
    // The lines that move data from the old names are in ALLOWLIST.
    re: /(?<![\w$.\/-])instant(?=[_-]\$\{|_user_(?:\$\{|'))/g,
    to: "sidekick",
    only: (file) => file.startsWith("client/"),
  },
  {
    id: "storage-dunder",
    // localStorage keys and window globals: __instantLogging,
    // __instant__flag__, __instant:explorer-..., __instantConfig,
    // __instantDbStore, __instant_patchFirefoxClicks.
    re: /(?<![\w$])__instant(?=[A-Z_:])/g,
    to: "__sidekick",
    only: (file) => file.startsWith("client/"),
  },
  {
    id: "workspace-name",
    // The client workspace's own, unpublished package names: the dashboard
    // and site (client/www) and the workspace root (client/package.json).
    re: /(?<![\w@/.-])instant-(www|local-monorepo)(?![\w-])/g,
    to: (_m, name) => (name === "www" ? "sidekick-www" : "sidekick-monorepo"),
  },
  {
    id: "cli-effect-tag",
    // The CLI's Effect Context.Tag ids, 'instant-cli/new/...'.
    re: /(?<=['"`])instant-cli\/new\//g,
    to: "sidekick-cli/new/",
  },
  {
    id: "sdk-identifier",
    // Identifiers with the name in them: InstantSchemaDef, IInstantDatabase,
    // createInstantRouteHandler, instantModuleName. Not the word on its own
    // or in English (instantly, dateStrToInstant: no capital follows),
    // InstantDB, or the __instant* globals and storage keys (the storage
    // card's).
    re: SDK_IDENTIFIER_RE,
    to: unlessForeign("sdk-identifier", renameSdkIdentifier),
    perFile: true,
    only: inIdentifierScope,
  },
  {
    id: "sdk-identifier-end",
    // The one identifier that ends with the name: the sample component in
    // platform's OAuth docs comment.
    re: /(?<![\w$])ConnectToInstant(?![\w$])/g,
    to: unlessForeign("sdk-identifier-end", () => "ConnectToSidekick"),
    perFile: true,
    only: inIdentifierScope,
  },
  {
    id: "umd-global",
    // The global of the script-tag (UMD) builds: `instant` becomes
    // `sidekick` in the packages' vite configs (name: 'instant') and where a
    // page uses it (instant.init(...), const { init } = instant;,
    // window.instant). Not a variable (return instant;) or SQL.
    re: UMD_GLOBAL_RE,
    to: unlessForeign("umd-global", () => "sidekick"),
    perFile: true,
    only: (file) =>
      inIdentifierScope(file) &&
      (!/vite\.config\.[cm]?[jt]s$/.test(file) ||
        file.startsWith("client/packages/")),
  },
  {
    id: "starter-route",
    // The starters' route handler: /api/instant (firstPartyPath, the route
    // file and TanStack's generated route tree), /api/instant-webhook in
    // samples.
    re: STARTER_ROUTE_RE,
    to: unlessForeign("starter-route", () => "api/sidekick"),
    perFile: true,
    only: inIdentifierScope,
  },
  {
    id: "backup-file",
    // The name of the zip file `backup download` writes by default.
    re: /(?<![\w-])instant-backup-(?=\$\{|<|\d)/g,
    to: "sidekick-backup-",
    only: (file) => /^(client|examples)\//.test(file),
  },
  {
    id: "oauth-window-name",
    // The name of the OAuth popup window in platform's oauth.ts, made unique
    // with a random suffix; nothing looks it up.
    re: /(?<=[`'"])instantdb_oauth_/g,
    to: "sidekick_oauth_",
    only: (file) => file.startsWith("client/packages/"),
  },
  {
    id: "fixture-email",
    // Addresses at Instant's domain in the packages' test data.
    re: /(?<=[\w.+-]@)instantdb\.com(?![\w.-])/g,
    to: "example.com",
    only: (file) => file.startsWith("client/packages/"),
  },
  {
    id: "docs-host",
    // Docs links in what the CLI and create-sidekick-app print and write, the
    // MCP server, the dashboard, site and docs, the sandbox and the examples
    // point at SidekickDB's docs site; the path stays.
    re: /https?:\/\/(?:www\.)?instantdb\.com(?=\/docs(?![\w-]))/g,
    to: "https://sidekickdb.co",
    only: isDocsHostPath,
  },
  {
    id: "docs-app-marker",
    // The marker in docs code samples that Fence.jsx replaces with the app's
    // ID line.
    re: /\/\/ Instant app(?![\w-])/g,
    to: "// SidekickDB app",
    only: (file) =>
      file.startsWith("client/www/app/docs/") ||
      file === "client/www/components/docs/Fence.jsx",
  },
  {
    id: "repo-link",
    // Links to upstream's repository, its tree and its files point at
    // SidekickDB's, in the same paths as "docs-host". Links to upstream's
    // pull requests, issues or other repositories are not rewritten.
    re: /https:\/\/github\.com\/instantdb\/instant(?=\/(?:tree|blob)\/main(?![\w.-])|(?![\w/.-]))/g,
    to: "https://github.com/SidekickDB/sidekick",
    only: isDocsHostPath,
  },
  ...CLIENT_TEXT_RULES,
  ...BRAND_TEXT_RULES,
  ...SIDEQL_CLIENT_RULES,
];

// Rules that rewrite a path or the create-app name, also inside a link. They
// run after every other rule (rulesFor), so after every rule that moves a
// link's host to SidekickDB's ("docs-host", "repo-link", "pkg-repo-url", and any rule added
// later that does the same: put it in COMMON_RULES or PACKAGE_JSON_RULES, never
// here or after these). A link is then either rewritten whole or left whole on
// upstream's host, where these rules skip it and the leftover check reports it.
// A file name, not a JavaScript member such as `instant.config`: after a
// path separator or a quote, or followed by an extension or a quote.
const CONFIG_FILE_RE =
  /(?<![\w.@-])instant\.(schema|perms|config|email)(?![\w-])(?:(?<=[/'"`]instant\.\w+)|(?=\.\w|['"`]))/g;

const PATH_RULES = [
  {
    id: "config-file",
    // The CLI's config files (PATH_RENAMES): instant.schema.ts, the import
    // '../instant.schema', the candidate 'app/instant.perms'.
    re: CONFIG_FILE_RE,
    to: (m, kind, ...args) =>
      inInstantLink(args.at(-1).slice(0, args.at(-2))) ? m : `sidekick.${kind}`,
  },
  {
    id: "create-app",
    // create-instant-app everywhere, also as a path segment: the directory
    // and the docs route moved too (PATH_RENAMES).
    re: /(?<![\w@-])create-instant-app(?![\w-])/g,
    to: outsideInstantLinks("create-sidekick-app"),
  },
  ...PATH_REF_RULES,
];

// Files whose instantdb.com docs links are rewritten by "docs-host"; any
// other instantdb.com link left in them is reported as a leftover.
export const DOCS_HOST_PATHS = [
  "client/packages/cli/src/",
  "client/packages/create-sidekick-app/src/",
  "client/packages/create-sidekick-app/template/",
  "client/packages/mcp/src/",
  "client/packages/platform/src/perms.ts",
  "client/packages/platform/src/schema.ts",
  "client/packages/platform/__tests__/src/perms.test.ts",
  "client/packages/platform/__tests__/src/schema.test.ts",
  // The dashboard, the site, the docs pages and the agent rules.
  "client/www/",
  "client/sandbox/",
  // The examples, including the starters create-sidekick-app offers.
  "examples/",
];

// Inside DOCS_HOST_PATHS but left alone until the card that deletes or
// renames them has landed (each holds Instant's own links on purpose).
export const DOCS_HOST_PENDING = [];

const inList = (list, f) =>
  list.some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p));

export function isDocsHostPath(file) {
  const f = toPosix(file);
  return inList(DOCS_HOST_PATHS, f) && !inList(DOCS_HOST_PENDING, f);
}

// Extra rules for package.json files only.
const PACKAGE_JSON_RULES = [
  {
    id: "pkg-bin-cli",
    // The binary in "bin" (applied there only): SidekickDB ships only
    // sidekick-cli.
    re: /^(\s*)"instant-cli"(\s*:\s*"bin\/)/,
    to: '$1"sidekick-cli"$2',
  },
  {
    id: "pkg-name-cli",
    re: /^(\s*"name":\s*)"instant-cli"/,
    to: '$1"@sidekickdb/cli"',
  },
  {
    id: "pkg-dep-cli",
    // "instant-cli": "<version spec>" in a dependency section. The binary
    // ("instant-cli": "bin/index.js") is "pkg-bin-cli"'s.
    re: /^(\s*)"instant-cli"(\s*:\s*)"(?=workspace:|link:|file:|npm:|catalog:|latest|next|\*|[\^~<>=]|\d)/,
    to: '$1"@sidekickdb/cli"$2"',
  },
  {
    id: "pkg-script-bin",
    // "scripts" values that run the installed binary: "... instant-cli push".
    re: /(?<=^\s*"[^"]+":\s*"(?:[^"]*[\s;&|(])?)instant-cli(?=[\s"])/g,
    to: "sidekick-cli",
  },
  {
    id: "pkg-script-key",
    // Script names such as "instant-cli-init" (renamed in PR #7).
    re: /^(\s*)"instant-cli-([\w:-]+)":(?=\s*")/,
    to: '$1"sidekick-cli-$2":',
  },
  {
    id: "pkg-repo-url",
    // repository / bugs / homepage of our own packages.
    re: /https:\/\/github\.com\/instantdb\/instant(?=[.\/"#])/g,
    to: "https://github.com/SidekickDB/sidekick",
    only: (file) => /^client\/packages\/[^/]+\/package\.json$/.test(file),
  },
];

// In the client pnpm workspace, a renamed package can only be resolved from
// the workspace: it is not published under the new name yet. A registry
// range would make pnpm look for an unpublished @sidekickdb/* package.
const WORKSPACE_PACKAGE_JSON =
  /^client\/(package\.json|packages\/[^/]+\/package\.json|sandbox\/[^/]+\/package\.json|www\/package\.json)$/;

export function isWorkspacePackageJson(file) {
  return WORKSPACE_PACKAGE_JSON.test(toPosix(file));
}

function workspaceSpecRule(file) {
  if (!isWorkspacePackageJson(file)) return null;
  return {
    id: "pkg-workspace-spec",
    re: /^(\s*"(?:@sidekickdb\/[\w-]+|create-sidekick-app)"\s*:\s*)"(?!workspace:)[^"]*"/,
    to: '$1"workspace:*"',
  };
}

const USER_FACING = /^(client\/www\/|examples\/)/;

function wireRulesFor(file) {
  return WIRE_RULES.filter((r) => !r.only || r.only(file));
}

function rulesFor(file) {
  const rules = [...WIRE_RULES, ...COMMON_RULES]
    .filter((r) => !r.only || r.only(file))
    .map((r) => (r.perFile ? { ...r, to: r.to(file) } : r));
  if (envRuleApplies(file)) rules.push(ENV_RULE);
  if (path.posix.basename(file) === "package.json") {
    for (const r of PACKAGE_JSON_RULES)
      if (!r.only || r.only(file)) rules.push(r);
  }
  return [
    ...rules,
    SERVER_NS_REF,
    ...PATH_RULES.filter((r) => !r.only || r.only(file)),
  ];
}

// ---------------------------------------------------------------------------

const CODE_EXT = /\.(?:[cm]?[jt]sx?|svelte|vue)$/;

const TRIGGER = new RegExp(
  [
    "instantdb",
    "instant-cli",
    "instant-app",
    CONFIG_FILE_RE.source,
    "instant-backup-",
    "instant-www",
    "instant-local-monorepo",
    "// Instant app",
    "[Ii]nstant[A-Z]",
    "ToInstant",
    String.raw`name:\s*['"]instant['"]`,
    String.raw`window\.instant`,
    "api/instant",
    "INSTANT_",
    "__instant",
    "instant_user_",
    String.raw`instant[_-]\$\{`,
    String.raw`instant[.;/\\\s]`,
    // SQL_RULES and STACK_RULES: instant_users, instant-bucket, :-instant}.
    String.raw`instant[-_}"'?]`,
    "-instant",
    "instant-standalone",
    "Instant [Ss]equence",
    "instant[-_]",
    "Instant(?:Streams|Testing)",
    // SERVER_TEXT_RULES: [instant], (.getNano instant), :instant,
    String.raw`instant(?:[\]),]|$)`,
    String.raw`instant\??[.:\[]`,
    ...PATH_REF_RULES.map((r) => escapeRe(r.from)),
    ...CLIENT_TEXT_RULES.map((r) => r.re.source),
    ...BRAND_TEXT_RULES.map((r) => r.re.source),
  ].join("|"),
);

const WIRE_TRIGGER = /instant(?:-|db |\s+signature)/i;
// The lines the sideql-wire-* and sideql-names rules can match.
const SIDEQL_TRIGGER = /[Ii]nsta(?:QL|ML|ql|ml|tx)/;
// The lines the SIDEQL_CLIENT_RULES can match.
const SIDEQL_CLIENT_TRIGGER = /[Ii]nsta(?:QL|ML|ql|ml|tx|Reddit)/;

/** Quick test: can any rule or leftover check match this line? */
export function mayNeedRename(line) {
  return (
    TRIGGER.test(line) ||
    WIRE_TRIGGER.test(line) ||
    SIDEQL_TRIGGER.test(line) ||
    SIDEQL_CLIENT_TRIGGER.test(line)
  );
}

// Heuristic for a JS regex literal: a '/' in operand position (after an
// operator, bracket, keyword or line start), a body, a closing '/' and flags.
const REGEX_LITERAL =
  /(?<=(?:^|[=(,:\[!&|?{};~+*%<>-]|\breturn|\btypeof)\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[dgimsuyv]*/g;

function splitLines(text) {
  // Keep line endings attached so joining is lossless.
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

// The workspace-spec rule applies only inside dependency sections; track
// which top-level section a package.json line is in.
function packageJsonSections(lines) {
  const out = [];
  let section = null;
  // Indentation of top-level keys (upstream uses two spaces).
  const first = lines.find((l) => /^\s+"/.test(l));
  const ind = first ? first.match(/^\s+/)[0] : "  ";
  const open = new RegExp(`^${ind}"([^"]+)":\\s*[{[]\\s*$`);
  const close = new RegExp(`^${ind}[}\\]]`);
  for (const line of lines) {
    const m = line.match(open);
    if (m) section = m[1];
    else if (close.test(line)) {
      out.push(section);
      section = null;
      continue;
    }
    out.push(section);
  }
  return out;
}

const DEP_SECTIONS = new Set([
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]);

export function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/**
 * Apply the rename to one file's text.
 * @returns {{ text: string, changes: {line:number, rule:string, before:string, after:string}[] }}
 */
export function normalizeText(file, text) {
  file = toPosix(file);
  if (isUntouched(file)) return { text, changes: [] };
  NAMES = sdkNameContext(text, file);
  const cljStates = /\.clj[cs]?$/.test(file)
    ? cljLineStates(splitLines(text))
    : null;
  CLJ = { file, line: null };
  // Excluded paths get only the environment variables and path references,
  // in WIRE_DIRS also the wire identifiers, in server/ the server
  // namespaces (serverNsRulesFor), and in server/ and self-hosting/ the SQL
  // and stack names (sqlRulesFor).
  const excluded = isExcluded(file);
  const rules = excluded
    ? [
        ...(envRuleApplies(file) ? [ENV_RULE] : []),
        ...(inWireDir(file) ? wireRulesFor(file) : []),
        ...serverNsRulesFor(file),
        ...sqlRulesFor(file),
        ...PATH_REF_RULES.filter((r) => !r.only || r.only(file)),
      ]
    : rulesFor(file);
  const lines = splitLines(text);
  const sections =
    !excluded && path.posix.basename(file) === "package.json"
      ? packageJsonSections(lines)
      : null;
  const changes = [];
  const out = lines.map((line, i) => {
    CLJ.line = cljStates?.[i] ?? null;
    if (!mayNeedRename(line)) return line;
    if (lineIsProtected(file, line)) return line;
    const orig = line;
    const { masked, unmask } = mask(file, line);
    line = masked;
    const applicable = rules.filter((r) => {
      if (!sections) return true;
      if (r.id === "pkg-dep-cli") return DEP_SECTIONS.has(sections[i]);
      if (r.id === "pkg-bin-cli") return sections[i] === "bin";
      if (r.id === "pkg-script-bin" || r.id === "pkg-script-key")
        return sections[i] === "scripts";
      return true;
    });
    const applied = new Set();
    const apply = (seg, inRegex) => {
      for (const r of applicable) {
        const next = seg.replace(r.re, r.to);
        if (next !== seg) {
          applied.add(r.id);
          seg = next;
        }
      }
      // A JS regex literal cannot contain an unescaped '/', so any
      // '@sidekickdb/' in one was introduced by a rule: escape it.
      return inRegex
        ? seg.replace(/(?<!\\)@sidekickdb\//g, "@sidekickdb\\/")
        : seg;
    };
    let cur = "";
    let last = 0;
    if (!excluded && CODE_EXT.test(file) && /instant-cli/.test(line)) {
      for (const m of line.matchAll(REGEX_LITERAL)) {
        if (!/instant-cli/.test(m[0])) continue;
        cur += apply(line.slice(last, m.index), false) + apply(m[0], true);
        last = m.index + m[0].length;
      }
    }
    cur = unmask(cur + apply(line.slice(last), false));
    if (cur !== orig) {
      changes.push({
        line: i + 1,
        rule: [...applied].join("+"),
        before: orig.trimEnd(),
        after: cur.trimEnd(),
      });
    }
    return cur;
  });
  // The workspace-spec rule needs the renamed key, so run it as a second
  // pass on lines the first pass produced.
  if (sections && isWorkspacePackageJson(file)) {
    const ws = workspaceSpecRule(file);
    for (let i = 0; i < out.length; i++) {
      if (!DEP_SECTIONS.has(sections[i])) continue;
      const next = out[i].replace(ws.re, ws.to);
      if (next !== out[i]) {
        changes.push({
          line: i + 1,
          rule: ws.id,
          before: out[i].trimEnd(),
          after: next.trimEnd(),
        });
        out[i] = next;
      }
    }
  }
  return { text: out.join(""), changes };
}

// ---------------------------------------------------------------------------
// Leftovers: old names that survive the rules and are not allowlisted. These
// need a person to decide (for example prose about the CLI, or a package
// upstream added after the rename).

const FOREIGN_NAME_RULES = [
  ["sdk-identifier", SDK_IDENTIFIER_RE, renameSdkIdentifier],
  [
    "sdk-identifier-end",
    /(?<![\w$])ConnectToInstant(?![\w$])/g,
    () => "ConnectToSidekick",
  ],
  ["umd-global", UMD_GLOBAL_RE, () => "sidekick"],
  ["starter-route", STARTER_ROUTE_RE, () => "api/sidekick"],
];

const LEFTOVER_CHECKS = [
  {
    id: "wire-header",
    // An old header name "wire-header" does not know.
    re: /(?<![\w-])(?:x-instant-[a-z]+(?:-[a-z]+)*|instant-(?:signature|[a-z]+-version))(?![\w-])/gi,
    test: () => true,
    hint: () =>
      "old header name: the server and the clients use only SidekickDB names (X-Sidekick-..., Sidekick-...). Add it to WIRE_X_HEADERS or WIRE_HEADERS in scripts/upstream/rename.mjs",
  },
  {
    id: "unknown-scoped-package",
    re: /@instantdb\\?\/([a-z0-9][a-z0-9-]*)/g,
    test: (m) =>
      !THIRD_PARTY.has(m[1]) && !SCOPED.has(m[1]) && !VENDORED.has(m[1]),
    hint: (m) =>
      `@instantdb/${m[1]} is not in the rename map. If upstream added a new package, add '${m[1]}' to SCOPED_PACKAGES in scripts/upstream/rename.mjs; if it is third-party, add it to THIRD_PARTY_SCOPED.`,
  },
  {
    id: "vendored-package",
    re: /@instantdb\\?\/([a-z0-9][a-z0-9-]*)/g,
    // Unmasked: a vendored package is reported even where a guard masks it.
    unmasked: true,
    test: (m) => VENDORED.has(m[1]),
    hint: (m) => vendoredHint(m[1]),
  },
  {
    id: "scoped-package",
    re: /@instantdb\\?\/([a-z0-9][a-z0-9-]*)/g,
    test: (m) => SCOPED.has(m[1]),
    hint: () => "old package name in a context the rules do not rewrite",
  },
  {
    id: "bare-scope",
    // A quoted '@instantdb' scope, unless the next path segment names a
    // package (join(..., '@instantdb', '<pkg>'), see scope-path-segment).
    re: /(['"`])@instantdb\1(?!\s*,\s*(['"])([a-z0-9-]+)\2)/g,
    test: () => true,
    hint: () =>
      "bare '@instantdb' scope: '@sidekickdb' if it means our packages",
  },
  {
    id: "scope-path-segment",
    // join(..., '@instantdb', '<pkg>') with a package that is neither ours
    // nor known third-party (vendored packages are reported too).
    re: /(['"`])@instantdb\1\s*,\s*(['"])([a-z0-9]+(?:-[a-z0-9]+)*)\2/g,
    test: (m) => !SCOPED.has(m[3]) && !THIRD_PARTY.has(m[3]),
    hint: (m) =>
      VENDORED.has(m[3])
        ? vendoredHint(m[3])
        : `path to @instantdb/${m[3]}, which is not in the rename map: add it to SCOPED_PACKAGES or THIRD_PARTY_SCOPED in scripts/upstream/rename.mjs`,
  },
  {
    id: "scope-directory",
    // node_modules/@instantdb on its own (no package after it).
    re: /node_modules\/@instantdb(?![\\/\w-])/g,
    test: () => true,
    hint: () =>
      "the bare node_modules/@instantdb scope directory can hold upstream's packages too; point it at the package you mean",
  },
  {
    id: "cli-name",
    re: /(?<![\w@/.-])instant-cli(?![\w-])/g,
    test: () => true,
    hint: () =>
      "instant-cli: use @sidekickdb/cli when naming the package, sidekick-cli when naming the command",
  },
  {
    id: "create-app-name",
    re: /(?<![\w@-])create-instant-app(?![\w-])/g,
    test: () => true,
    hint: (m) =>
      inInstantLink(m.input.slice(0, m.index))
        ? "create-instant-app in a link to Instant's site or repository: point it at SidekickDB's page (create-sidekick-app) or remove it"
        : "create-instant-app: use create-sidekick-app (the package, its directory and its docs route)",
  },
  {
    id: "repo-url",
    re: /github\.com\/instantdb\/instant(?![\w-])/g,
    test: (_m, file) => /^client\/packages\/[^/]+\/package\.json$/.test(file),
    hint: () => "package metadata should point at SidekickDB/sidekick",
  },
  {
    id: "upstream-repo-link",
    // A link to upstream's GitHub organization that "repo-link" does not
    // rewrite (a pull request, an issue, a commit list, .git, http://, a
    // bare or differently cased host, another repository).
    re: /(?:https?:\/\/)?(?:www\.)?github\.com\/instantdb(?![\w-])[^\s)"'`<>\]]*/gi,
    unmasked: true,
    test: (_m, file) => isDocsHostPath(file),
    hint: () =>
      "link to upstream's GitHub: point it at https://github.com/SidekickDB/sidekick (repository, tree/main, blob/main) or remove it; a link that must stay goes in ALLOWLIST with a reason",
  },
  {
    id: "instant-site-link",
    // An instantdb.com link "docs-host" does not rewrite (essays, pricing,
    // Discord, the hosted dashboard, a docs link without a scheme).
    re: /(?<![\w.@-])(?:https?:\/\/)?(?:www\.)?instantdb\.com(?![\w-])/g,
    test: (_m, file) => isDocsHostPath(file),
    hint: () =>
      "instantdb.com link: remove it, or point at the user's SidekickDB dashboard; docs links are https://sidekickdb.co/docs/...",
  },
];

// SideQL rename: a derived name the rules left, in any letter case: a
// capitalisation they do not rewrite (instaQL, InstaTx, INSTAQL) or a file
// outside their paths. Scanned in the excluded directories too (the
// server's rules run there), not in the files that name upstream's
// spellings on purpose (isUntouched) or in applied migrations. An unknown
// exported type is reported once, as "sideql-name".
const DERIVED_NAME_ANY_CASE = /insta(?:ql|ml|tx|reddit)/gi;

function scanDerivedNames(file, text) {
  if (isUntouched(file) || file.startsWith("server/resources/migrations/"))
    return [];
  const found = [];
  splitLines(text).forEach((line, i) => {
    const unknownTypes = inSideqlScope(file)
      ? [...line.matchAll(SIDEQL_IDENTIFIER_RE)]
          .filter((m) => !SIDEQL_NAMES.has(m[0]))
          .map((m) => m.index)
      : [];
    for (const m of line.matchAll(DERIVED_NAME_ANY_CASE)) {
      if (unknownTypes.includes(m.index)) continue;
      found.push({
        line: i + 1,
        id: "sideql-spelling",
        text: line.trim().slice(0, 200),
        hint: `${m[0]} is not rewritten by the SideQL rename rules here: add the spelling or the path to a rule in rename.mjs (UPSTREAM.md, "SideQL rename") and normalize again`,
      });
    }
  });
  return found;
}

/** @returns {{line:number, id:string, text:string, hint:string}[]} */
export function scanLeftovers(file, text) {
  file = toPosix(file);
  if (isExcluded(file)) return scanDerivedNames(file, text);
  NAMES = sdkNameContext(text, file);
  const found = [];
  if (
    /^client\/packages\/[^/]+\/package\.json$/.test(file) &&
    /"name":\s*"(@sidekickdb\/|create-sidekick-app)/.test(text) &&
    !text.includes("https://github.com/SidekickDB/sidekick/issues")
  ) {
    found.push({
      line: 1,
      id: "package-bugs-field",
      text: file,
      hint: 'add "bugs": { "url": "https://github.com/SidekickDB/sidekick/issues" } after "repository" (as in PR #7)',
    });
  }
  splitLines(text).forEach((line, i) => {
    if (inSideqlScope(file) && SIDEQL_CLIENT_TRIGGER.test(line)) {
      for (const m of line.matchAll(SIDEQL_IDENTIFIER_RE)) {
        if (SIDEQL_NAMES.has(m[0])) continue;
        found.push({
          line: i + 1,
          id: "sideql-name",
          text: line.trim().slice(0, 200),
          hint: `${m[0]} is not in SIDEQL_IDENTIFIERS: if it is SidekickDB's, add it there and to the table of renamed exports in UPSTREAM.md ("SideQL rename") and normalize again`,
        });
      }
    }
    if (
      inIdentifierScope(file) &&
      /instant/i.test(line) &&
      !lineIsProtected(file, line)
    ) {
      const scan = mask(file, line).masked;
      for (const [id, re, rename] of FOREIGN_NAME_RULES) {
        if (
          id === "umd-global" &&
          /vite\.config\.[cm]?[jt]s$/.test(file) &&
          !file.startsWith("client/packages/")
        )
          continue;
        for (const m of scan.matchAll(re)) {
          if (rename(m[0]) === m[0]) continue;
          const why = foreignNameContext(file, scan, m.index, id, m[0]);
          if (why)
            found.push({
              line: i + 1,
              id: "foreign-name",
              text: line.trim().slice(0, 200),
              hint: `${m[0]} (${why}): ${id} left it; rename it by hand if it is SidekickDB's (or add it to SDK_IDENTIFIERS), leave it if it is someone else's`,
            });
        }
      }
    }
    if (
      !/instantdb|instant-cli|instant-app/i.test(line) &&
      !WIRE_TRIGGER.test(line)
    )
      return;
    if (lineIsProtected(file, line)) return;
    const scan = mask(file, line).masked;
    for (const c of LEFTOVER_CHECKS) {
      for (const m of (c.unmasked ? line : scan).matchAll(c.re)) {
        if (c.test(m, file)) {
          found.push({
            line: i + 1,
            id: c.id,
            text: line.trim().slice(0, 200),
            hint: c.hint(m),
          });
        }
      }
    }
  });
  return [...found, ...scanDerivedNames(file, text)];
}
