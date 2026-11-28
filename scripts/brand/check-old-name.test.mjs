// SidekickDB: tests for check-old-name.mjs. The old name is never spelled out
// here, so this file passes the check it tests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ALLOWLIST_FILE,
  OLD_NAME,
  check,
  globToRegExp,
  parseAllowlist,
  run,
} from "./check-old-name.mjs";

const N = OLD_NAME;
const Cap = N[0].toUpperCase() + N.slice(1);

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
    `done | ** | ${N.toUpperCase()}_[A-Z_]+ | a | env names are gone`,
    `text | src/** | - | a | the rest of src`,
  ]);
  const { findings, stale } = check({
    files: [],
    lines: [
      line("src/a.ts", `${N.toUpperCase()}_APP_ID`),
      line("src/b.ts", `${Cap}Error`),
    ],
    entries,
  });
  assert.deepEqual(findings, [
    "src/a.ts:1: back after its layer was finished (a)",
  ]);
  assert.deepEqual(stale, []);
});

test("an entry that covers nothing is reported, a done entry is not", () => {
  const entries = entriesOf([
    `text | gone/** | - | a | removed`,
    `path | gone/** | - | a | removed`,
    `done | ** | X-${Cap}-[A-Za-z]+ | a | headers are gone`,
  ]);
  const { stale } = check({ files: [], lines: [], entries });
  assert.equal(stale.length, 2);
  assert.match(stale[0], /:2: covers nothing any more/);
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
  assert.match(bad(["## a", "done | ** | - | a | r"])[0], /needs a regex/);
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
});
