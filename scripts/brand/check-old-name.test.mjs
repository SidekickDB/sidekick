// SidekickDB: tests for check-old-name.mjs. Neither the old name nor a derived
// name is spelled out here, so this file passes the check it tests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ALLOWLIST_FILE,
  DERIVED_ALLOWLIST_FILE,
  OLD_NAME,
  TERMS,
  check,
  compareWithBase,
  globToRegExp,
  parseAllowlist,
  run,
} from "./check-old-name.mjs";

const N = OLD_NAME;
const Cap = N[0].toUpperCase() + N.slice(1);
const DERIVED = TERMS[1];
// The derived names in parts: the prefix and each spelling of an ending.
const D = "Ins" + "ta";
const derived = [
  `${D}QL`,
  `${D}ql`,
  `${D.toLowerCase()}ql`,
  `${D}ML`,
  `${D.toLowerCase()}ml`,
  `${D.toLowerCase()}tx`,
  `${D}Reddit`,
];

const entriesOf = (rows) => {
  const { entries, errors } = parseAllowlist(
    ["## a: card A", ...rows].join("\n"),
  );
  assert.deepEqual(errors, []);
  return entries;
};
const line = (file, text) => ({ file, line: 1, text });

test("a match outside the allowlist fails with file and line", () => {
  const { findings } = check({
    files: ["src/new.ts"],
    lines: [{ file: "src/new.ts", line: 7, text: `const x = "${N}";` }],
    entries: entriesOf([`text | docs/** | - | a | prose`]),
  });
  assert.deepEqual(findings, ["src/new.ts:7: not in the allowlist"]);
});

test("any letter case matches; words that only contain the letters do not", () => {
  const texts = [N.toUpperCase() + "_APP_ID", `${Cap}DB`, `${N}ly`];
  const { findings } = check({
    files: [],
    lines: texts.map((t) => line("a.ts", t)),
    entries: [],
  });
  assert.equal(findings.length, 3);
  const clean = check({
    files: [],
    lines: [`${N}iate`, `${Cap}iation`, `${N}aneous`, "instance"].map((t) =>
      line("a.ts", t),
    ),
    entries: [],
  });
  assert.deepEqual(clean.findings, []);
});

test("a path with the old name needs a path entry, a text entry is not enough", () => {
  const file = `src/${N}/core.ts`;
  const text = entriesOf([`text | src/** | - | a | code`]);
  assert.deepEqual(check({ files: [file], lines: [], entries: text }).findings, [
    `${file} (path): not in the allowlist`,
  ]);
  const both = entriesOf([`path | src/** | - | a | directory`]);
  assert.deepEqual(check({ files: [file], lines: [], entries: both }).findings, []);
});

test("a regex entry covers only the matches it contains", () => {
  const entries = entriesOf([`text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env`]);
  const text = `${N.toUpperCase()}_APP_ID // read by ${Cap}`;
  const { findings } = check({ files: [], lines: [line("a.ts", text)], entries });
  assert.deepEqual(findings, ["a.ts:1: not in the allowlist"]);
  assert.equal(entries[0].hits, 1);
});

test("every match on a line needs cover, from the first entry that fits", () => {
  const entries = entriesOf([
    `text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env`,
    `text | src/** | - | a | the rest of src`,
  ]);
  const text = `${N.toUpperCase()}_APP_ID // read by ${Cap}`;
  const { findings, stale } = check({
    files: [],
    lines: [line("src/a.ts", text)],
    entries,
  });
  assert.deepEqual(findings, []);
  assert.deepEqual(stale, []);
  assert.deepEqual(
    entries.map((e) => e.hits),
    [1, 1],
  );
});

test("a done entry fails a match that a later entry would allow", () => {
  const entries = entriesOf([
    `done-text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env names are gone`,
    `done-path | ** | ${N}\\.schema\\. | a | config files are renamed`,
    `text | src/** | - | a | the rest of src`,
    `path | src/** | - | a | the rest of src`,
  ]);
  const { findings, stale } = check({
    files: [`src/${N}.schema.ts`, `src/${N}/b.ts`],
    lines: [
      line("src/a.ts", `${N.toUpperCase()}_APP_ID`),
      line(`src/${N}/b.ts`, `${Cap}Error`),
    ],
    entries,
  });
  assert.deepEqual(findings, [
    `src/${N}.schema.ts (path): this name is finished (a), it is back`,
    "src/a.ts:1: this name is finished (a), it is back",
  ]);
  assert.deepEqual(stale, []);
});

test("an entry that covers nothing: delete it, or mark a regex entry done", () => {
  const entries = entriesOf([
    `text | gone/** | - | a | removed`,
    `path | gone/** | - | a | removed`,
    `text | ** | X-${Cap}-[A-Za-z]+ | a | headers`,
    `done-text | ** | ${N}_users | a | tables are renamed`,
  ]);
  const { stale } = check({ files: [], lines: [], entries });
  assert.equal(stale.length, 3);
  assert.match(stale[0], /:2: covers nothing any more, delete the entry/);
  assert.match(stale[2], /:4: covers nothing any more, change its kind to done-text/);
});

test("against a base: a regex entry stays, as it was or done", () => {
  const base = entriesOf([
    `text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env`,
    `path | ** | ${N}\\.schema\\. | a | config files`,
    `done-text | ** | ${N}_users | a | tables`,
    `text | src/** | - | a | the rest of src`,
  ]);
  const flipped = entriesOf([
    `done-text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env`,
    `done-path | ** | ${N}\\.schema\\. | a | config files`,
    `done-text | ** | ${N}_users | a | tables`,
  ]);
  const ok = { problems: [], notes: [] };
  assert.deepEqual(compareWithBase(base, flipped), ok);
  assert.deepEqual(compareWithBase(base, base), ok);

  const deleted = entriesOf([
    `done-text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env`,
    `text | ** | ${N}_users | a | tables`,
    `text | src/** | - | a | the rest of src`,
  ]);
  const { problems } = compareWithBase(base, deleted);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /schema.*is gone; a regex entry is kept.*done-path/);
  assert.match(problems[1], /_users" was done and allows the name again/);
});

test("against a base: order is kept, new entries are noted", () => {
  const rows = [
    `done-text | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env`,
    `text | src/** | - | a | the rest of src`,
    `text | docs/** | - | a | prose`,
  ];
  const base = entriesOf(rows);
  const moved = compareWithBase(base, entriesOf([rows[1], rows[0], rows[2]]));
  assert.equal(moved.problems.length, 1);
  assert.match(moved.problems[0], /:2: entries are not in the order of the base/);

  const shorter = compareWithBase(base, entriesOf([rows[0], rows[2]]));
  assert.deepEqual(shorter, { problems: [], notes: [] });

  const added = compareWithBase(
    base,
    entriesOf([`text | src/one.ts | ${Cap} | a | narrow`, ...rows]),
  );
  assert.deepEqual(added.problems, []);
  assert.equal(added.notes.length, 1);
  assert.match(added.notes[0], /:2: entry is not in the base's list/);
});

test("the allowlist file is not checked against itself", () => {
  const { findings } = check({
    files: [ALLOWLIST_FILE],
    lines: [line(ALLOWLIST_FILE, `text | server/src/${N}/** | - | a | b`)],
    entries: [],
  });
  assert.deepEqual(findings, []);
});

test("parseAllowlist rejects malformed entries", () => {
  const bad = (rows) => parseAllowlist(rows.join("\n")).errors;
  assert.match(bad(["text | ** | - | a | r"])[0], /not the heading it is under/);
  assert.match(bad(["## a", "text | ** | - | b | r"])[0], /not the heading/);
  assert.match(bad(["## a", "text | ** | - | a"])[0], /expected 5 fields/);
  assert.match(bad(["## a", "keep | ** | - | a | r"])[0], /unknown kind/);
  assert.match(bad(["## a", "done-text | ** | - | a | r"])[0], /needs a regex/);
  assert.match(bad(["## a", "done | ** | x | a | r"])[0], /unknown kind/);
  assert.match(bad(["## a", "text | ** | ( | a | r"])[0], /Invalid regular/);
  assert.deepEqual(bad(["# note", "", "## a: card", "text | ** | - | a | r"]), []);
});

test("globs: * stays inside a directory, ** crosses them", () => {
  assert.ok(globToRegExp("a/*.json").test("a/b.json"));
  assert.ok(!globToRegExp("a/*.json").test("a/b/c.json"));
  assert.ok(globToRegExp("a/**").test("a/b/c.json"));
  assert.ok(globToRegExp("**/x.yaml").test("x.yaml"));
  assert.ok(globToRegExp("**/x.yaml").test("a/b/x.yaml"));
  assert.ok(!globToRegExp("a.b").test("aXb"));
});

test("in a repository: passes when allowed, fails on a new file", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "old-name-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe" });
  const write = (f, s) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), s);
  };
  git("init", "-q");
  write(
    ALLOWLIST_FILE,
    `## legacy: card L\ntext | legacy/** | - | legacy | old code\npath | legacy/** | - | legacy | old code\n`,
  );
  write(`legacy/${N}.ts`, `export const name = "${Cap}";\n`);
  write("src/clean.ts", "export const instance = 1;\n");
  write("bin/blob.bin", Buffer.from([0, 1, 2, ...Buffer.from(N), 0]));
  git("add", "-A");
  const first = run(root);
  assert.equal(first.ok, true, first.output);
  assert.match(first.output, /2 allowed match\(es\)/);

  write("src/added.ts", `// talks to ${Cap}\n`);
  write(`src/${N}-thing.bin`, Buffer.from([0, 1, 2]));
  git("add", "-A");
  const second = run(root);
  assert.equal(second.ok, false);
  assert.match(second.output, /src\/added\.ts:1: not in the allowlist/);
  assert.match(second.output, /-thing\.bin \(path\): not in the allowlist/);
  assert.match(second.output, /propose it to the\s+planner/);

  // Deleting a regex entry instead of finishing its name fails against the base.
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "base");
  assert.equal(run(root, { base: "HEAD" }).ok, false);
  fs.rmSync(path.join(root, "src/added.ts"));
  fs.rmSync(path.join(root, `src/${N}-thing.bin`));
  write(
    ALLOWLIST_FILE,
    `## legacy: card L\ntext | legacy/** | ${Cap} | legacy | old code\npath | legacy/** | - | legacy | old code\n`,
  );
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "regex entry");
  assert.equal(run(root, { base: "HEAD" }).ok, true);
  write(
    ALLOWLIST_FILE,
    `## legacy: card L\ntext | legacy/** | - | legacy | old code\npath | legacy/** | - | legacy | old code\n`,
  );
  git("add", "-A");
  const third = run(root, { base: "HEAD" });
  assert.equal(third.ok, false);
  assert.match(third.output, /is gone; a regex entry is kept/);
  const unknown = run(root, { base: "no-such-commit" });
  assert.equal(unknown.ok, false);
  assert.match(unknown.output, /--base no-such-commit: no such commit here/);
});

test("derived names: every spelling matches, inside identifiers too", () => {
  const texts = [
    ...derived,
    `import { ${derived[0]}Entity } from "x";`,
    `:${derived[2]}-query`,
    `${derived[2]}_topic`,
    `opTo${derived[1]}Op`,
    `${derived[0].toUpperCase()}_X`,
  ];
  const { findings } = check({
    files: [],
    lines: texts.map((t, i) => ({ file: "client/www/a.ts", line: i + 1, text: t })),
    entries: [],
    term: DERIVED,
  });
  assert.equal(findings.length, texts.length);
  assert.equal(findings[0], "client/www/a.ts:1: not in the allowlist");
});

test("derived names: the library, ordinary words and the old name do not match", () => {
  const words = [
    `${D.toLowerCase()}parse`,
    "install",
    "instance",
    "instantiate",
    "instability",
    "painstakingly",
    "Instagram",
    N,
    `${Cap}DB`,
  ];
  const { findings } = check({
    files: words.map((w) => `src/${w}.ts`),
    lines: words.map((t) => line("a.ts", t)),
    entries: [],
    term: DERIVED,
  });
  assert.deepEqual(findings, []);
});

test("derived names: in every area, in a path, outside the allowlist", () => {
  const entries = parseAllowlist(
    [
      "## permanent: for good",
      "text | UPSTREAM.md | - | permanent | history",
      "## server: card 3",
      "text | server/** | - | server | code",
    ].join("\n"),
    DERIVED_ALLOWLIST_FILE,
  ).entries;
  const files = [
    "server/src/a.clj",
    "client/packages/core/src/a.ts",
    "client/www/app/docs/a/page.md",
    "examples/a/b.ts",
    `client/packages/core/src/${derived[2]}2.ts`,
  ];
  const lines = derived.flatMap((t) =>
    files.map((file, i) => ({ file, line: i + 1, text: `x ${t} y` })),
  );
  lines.push({ file: "UPSTREAM.md", line: 9, text: derived[0] });
  const { findings, stale } = check({ files, lines, entries, term: DERIVED });
  assert.deepEqual(stale, []);
  assert.ok(findings.includes(`client/packages/core/src/${derived[2]}2.ts (path): not in the allowlist`));
  for (const f of files.slice(1))
    assert.ok(findings.some((x) => x.startsWith(`${f}:`)), f);
  assert.ok(!findings.some((x) => x.startsWith("server/src/a.clj")));
  assert.equal(findings.length, 1 + derived.length * (files.length - 1));
});

test("in a repository: the derived names have their own allowlist", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "derived-name-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe" });
  const commit = (m) =>
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", m);
  const write = (f, s) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), s);
  };
  const list = (rows) =>
    write(DERIVED_ALLOWLIST_FILE, ["## server: card 3", ...rows, ""].join("\n"));
  git("init", "-q");
  write(ALLOWLIST_FILE, "# nothing\n");
  list(["path | server/** | - | server | files", "text | server/** | - | server | code"]);
  write(`server/src/${derived[2]}.clj`, `(ns a.${derived[2]}) ; ${derived[0]}\n`);
  write("server/deps.edn", `{${D.toLowerCase()}parse/${D.toLowerCase()}parse {}}\n`);
  git("add", "-A");
  const first = run(root);
  assert.equal(first.ok, true, first.output);
  assert.match(
    first.output,
    /Derived names: 3 allowed match\(es\) on 1 line\(s\) and 1 path\(s\), none outside/,
  );
  commit("base");

  // A new file under the dashboard: fails, naming file and line.
  write("client/www/a.ts", `\n// ${derived[0]}Entity\n`);
  git("add", "-A");
  const second = run(root);
  assert.equal(second.ok, false);
  assert.match(second.output, /client\/www\/a\.ts:2: not in the allowlist/);
  assert.match(second.output, /being renamed to SideQL/);
  fs.rmSync(path.join(root, "client/www/a.ts"));

  // An entry that still covers a match is needed; one that covers nothing fails.
  list(["text | server/** | - | server | code"]);
  git("add", "-A");
  assert.match(run(root).output, /\.clj \(path\): not in the allowlist/);
  list([
    "path | server/** | - | server | files",
    "text | server/** | - | server | code",
    "text | client/** | - | server | gone",
  ]);
  git("add", "-A");
  const stale = run(root, { base: "HEAD" });
  assert.equal(stale.ok, false);
  assert.match(
    stale.output,
    new RegExp(`${DERIVED_ALLOWLIST_FILE}:4: covers nothing any more, delete the entry`),
  );
  assert.match(stale.output, /:4: entry is not in the base's list/);

  // Against the base: entries keep their order in this list too.
  list(["text | server/** | - | server | code", "path | server/** | - | server | files"]);
  git("add", "-A");
  const moved = run(root, { base: "HEAD" });
  assert.equal(moved.ok, false);
  assert.match(
    moved.output,
    new RegExp(`${DERIVED_ALLOWLIST_FILE}:2: entries are not in the order of the base`),
  );
});

test("a missing allowlist allows nothing", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "derived-name-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe" });
  fs.writeFileSync(path.join(root, "a.md"), `${derived[3]}\n`);
  git("init", "-q");
  git("add", "-A");
  const r = run(root);
  assert.equal(r.ok, false);
  assert.match(r.output, /a\.md:1: not in the allowlist/);
});
