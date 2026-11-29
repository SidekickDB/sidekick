// Run with: node --test scripts/upstream/*.test.mjs
// Path rules (PATH_RENAMES) in a real merge, in a temporary repository.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkOldPaths } from "./check.mjs";
import { git, gitTry, lines } from "./git.mjs";
import {
  mergeMovedFile,
  moveOldPaths,
  normalizeFiles,
} from "./normalize-rename.mjs";

const OLD = "client/packages/create-instant-app";
const NEW = "client/packages/create-sidekick-app";
const numbered = (n, edit = {}) =>
  Array.from({ length: n }, (_, i) => edit[i + 1] ?? `line ${i + 1}`).join(
    "\n",
  ) + "\n";

// Base: a file under the old path. Upstream edits it (and adds a file there
// with `added`); SidekickDB moves the directory and edits the file too.
function repoWithMergeInProgress({ upstreamEdit, ourEdit, added }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-paths-"));
  const g = (...args) => git(args, { cwd: root });
  const write = (f, t) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), t);
  };
  g("init", "-q", "-b", "main");
  g("config", "user.email", "t@example.com");
  g("config", "user.name", "t");
  write(`${OLD}/notes.md`, numbered(20));
  g("add", "-A");
  g("commit", "-qm", "base");
  g("switch", "-qc", "up");
  write(`${OLD}/notes.md`, numbered(20, upstreamEdit));
  if (added) write(`${OLD}/added.md`, added);
  g("add", "-A");
  g("commit", "-qm", "upstream");
  g("switch", "-q", "main");
  g("mv", OLD, NEW);
  write(`${NEW}/notes.md`, numbered(20, ourEdit));
  g("add", "-A");
  g("commit", "-qm", "move");
  // Without rename detection git leaves the old path as "deleted by us,
  // modified by them", which is what a heavily edited moved file gets.
  gitTry(
    ["-c", "merge.renames=false", "merge", "--no-ff", "--no-commit", "up"],
    {
      cwd: root,
    },
  );
  return root;
}

function unmerged(root) {
  const m = new Map();
  for (const l of lines(git(["ls-files", "-u"], { cwd: root }))) {
    const [meta, p] = l.split("\t");
    if (!m.has(p)) m.set(p, new Set());
    m.get(p).add(Number(meta.split(" ")[2]));
  }
  return m;
}

function withTmp(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sk-paths-tmp-"));
  try {
    return fn(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test("an upstream change at an old path is merged into the new path", () => {
  const root = repoWithMergeInProgress({
    upstreamEdit: { 2: "cd packages/create-instant-app && pnpm dev" },
    ourEdit: { 15: "line fifteen, SidekickDB" },
    added: "new upstream file\n",
  });
  try {
    const stages = unmerged(root).get(`${OLD}/notes.md`);
    assert.deepEqual([...stages].sort(), [1, 3]);
    const r = withTmp((tmp) =>
      mergeMovedFile({ root, from: `${OLD}/notes.md`, stages, tmp }),
    );
    assert.equal(r.status, "resolved");
    assert.equal(r.to, `${NEW}/notes.md`);
    // Both edits, and upstream's path reference renamed.
    assert.equal(
      fs.readFileSync(path.join(root, NEW, "notes.md"), "utf8"),
      numbered(20, {
        2: "cd packages/create-sidekick-app && pnpm dev",
        15: "line fifteen, SidekickDB",
      }),
    );
    assert.equal(unmerged(root).size, 0);
    assert.ok(!fs.existsSync(path.join(root, OLD, "notes.md")));

    // The file upstream added at the old path moves too.
    assert.equal(checkOldPaths(root).length, 1);
    const moves = moveOldPaths({ root });
    assert.deepEqual(moves.moved, [
      { from: `${OLD}/added.md`, to: `${NEW}/added.md` },
    ]);
    assert.deepEqual(checkOldPaths(root), []);
    assert.deepEqual(lines(git(["ls-files"], { cwd: root })).sort(), [
      `${NEW}/added.md`,
      `${NEW}/notes.md`,
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a conflicting change at an old path stays unmerged until resolved", () => {
  const root = repoWithMergeInProgress({
    upstreamEdit: { 5: "upstream's line 5" },
    ourEdit: { 5: "SidekickDB's line 5" },
  });
  try {
    const from = `${OLD}/notes.md`;
    const r = withTmp((tmp) =>
      mergeMovedFile({ root, from, stages: unmerged(root).get(from), tmp }),
    );
    assert.equal(r.status, "conflict");
    const text = fs.readFileSync(path.join(root, NEW, "notes.md"), "utf8");
    assert.match(text, /^<{7} SidekickDB\nSidekickDB's line 5\n/m);
    assert.match(text, /^upstream's line 5\n>{7} upstream$/m);
    // The old path blocks the commit, and is not moved over the new one.
    assert.ok(unmerged(root).has(from));
    assert.deepEqual(moveOldPaths({ root }), { moved: [], blocked: [] });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a file at an old path whose new path is taken is not moved", () => {
  const root = repoWithMergeInProgress({
    upstreamEdit: { 1: "x" },
    ourEdit: {},
  });
  try {
    gitTry(["merge", "--abort"], { cwd: root });
    fs.mkdirSync(path.join(root, OLD));
    fs.writeFileSync(path.join(root, OLD, "notes.md"), "stray\n");
    git(["add", "-A"], { cwd: root });
    assert.deepEqual(moveOldPaths({ root, check: true }).blocked, [
      { from: `${OLD}/notes.md`, to: `${NEW}/notes.md` },
    ]);
    assert.match(
      checkOldPaths(root)[0],
      /belongs at client\/packages\/create-sidekick-app\/notes\.md/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("sync: conflicts with default rename detection go to the right branch", async () => {
  const { resolveConflicts } = await import("./sync.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-paths-sync-"));
  const g = (...args) => git(args, { cwd: root });
  const write = (f, t) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), t);
  };
  try {
    g("init", "-q", "-b", "main");
    g("config", "user.email", "t@example.com");
    g("config", "user.name", "t");
    for (const f of ["keep", "heavy", "gone", "conflict"])
      write(`${OLD}/${f}.md`, numbered(20).replace(/line/g, `${f} line`));
    g("add", "-A");
    g("commit", "-qm", "base");
    const base = g("rev-parse", "HEAD");
    g("switch", "-qc", "up");
    const edit = (f, n, text) => {
      const p = path.join(root, f);
      const l = fs.readFileSync(p, "utf8").split("\n");
      l[n - 1] = text;
      fs.writeFileSync(p, l.join("\n"));
    };
    write(`${OLD}/added.md`, "added upstream\n");
    edit(`${OLD}/heavy.md`, 2, "upstream's line 2");
    fs.rmSync(path.join(root, OLD, "gone.md"));
    edit(`${OLD}/conflict.md`, 5, "upstream's line 5");
    g("add", "-A");
    g("commit", "-qm", "upstream");
    g("switch", "-q", "main");
    g("mv", OLD, NEW);
    // Too different for git to pair with its old path (7 of 20 lines kept).
    for (let n = 8; n <= 20; n++)
      edit(`${NEW}/heavy.md`, n, `SidekickDB's line ${n}`);
    edit(`${NEW}/gone.md`, 3, "SidekickDB's line 3");
    edit(`${NEW}/conflict.md`, 5, "SidekickDB's line 5");
    g("add", "-A");
    g("commit", "-qm", "move");
    gitTry(["merge", "--no-ff", "--no-commit", "up"], { cwd: root });

    const stages = unmerged(root);
    assert.deepEqual([...stages.get(`${NEW}/added.md`)], [3]);
    assert.deepEqual([...stages.get(`${OLD}/heavy.md`)].sort(), [1, 3]);
    assert.deepEqual([...stages.get(`${NEW}/gone.md`)].sort(), [1, 2]);
    assert.deepEqual([...stages.get(`${NEW}/conflict.md`)].sort(), [1, 2, 3]);

    const r = resolveConflicts({
      root,
      attribution: new Map(),
      upstreamFiles: { commitsFor: () => [] },
      ours: "HEAD",
      base,
    });
    assert.deepEqual(r.resolved.map((x) => x.file).sort(), [
      `${NEW}/added.md`,
      `${NEW}/heavy.md`,
    ]);
    assert.deepEqual(
      Object.fromEntries(r.remaining.map((x) => [x.file, x.kind])),
      {
        [`${NEW}/gone.md`]: "modified by SidekickDB, deleted upstream",
        [`${NEW}/conflict.md`]: "content; rename already applied to all sides",
      },
    );
    assert.deepEqual([...unmerged(root).keys()].sort(), [
      `${NEW}/conflict.md`,
      `${NEW}/gone.md`,
    ]);
    const heavy = fs.readFileSync(path.join(root, NEW, "heavy.md"), "utf8");
    assert.match(heavy, /^upstream's line 2$/m);
    assert.match(heavy, /^SidekickDB's line 20$/m);
    assert.ok(!fs.existsSync(path.join(root, OLD)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("sync report: every upstream change at an old path, deletions apart", async () => {
  const { oldPathFlags } = await import("./sync.mjs");
  const flags = oldPathFlags(
    [`${OLD}/a.ts`, `${OLD}/b.ts`, "client/packages/cli/src/c.ts"],
    [`${OLD}/b.ts`, "client/packages/cli/src/d.ts"],
  );
  assert.equal(flags.length, 2);
  assert.match(
    flags[0],
    /^Changed upstream at an old path: .*\/a\.ts is merged into client\/packages\/create-sidekick-app\/a\.ts/,
  );
  assert.match(
    flags[1],
    /^Deleted upstream at an old path: .*\/b\.ts\. Decide whether to delete client\/packages\/create-sidekick-app\/b\.ts/,
  );
});

test("normalizeFiles: a non-UTF-8 file is reported, except in excluded paths", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-latin1-"));
  try {
    const bytes = Buffer.from("caf\xe9 @instantdb/react\n", "latin1");
    for (const f of ["client/a.md", ".github/a.md"]) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), bytes);
    }
    const r = normalizeFiles(["client/a.md", ".github/a.md"], { root });
    assert.deepEqual(
      r.leftovers.map((l) => [l.file, l.items[0].id]),
      [["client/a.md", "not-utf8"]],
    );
    assert.deepEqual(r.changed, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a server file at an old path is merged with its namespaces renamed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sk-ns-"));
  const g = (...args) => git(args, { cwd: root });
  const write = (f, t) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), t);
  };
  const from = "server/src/instant/x.clj";
  const to = "server/src/sidekick/x.clj";
  const ns = (name) => `(ns ${name}.x`;
  const file = (prefix, edit = {}) =>
    numbered(20, {
      1: ns(prefix),
      2: `  (:require [${prefix}.util.json :as json]`,
      3: `            [${prefix}.config :as config]))`,
      ...edit,
    });
  try {
    g("init", "-q", "-b", "main");
    g("config", "user.email", "t@example.com");
    g("config", "user.name", "t");
    write(from, file("instant"));
    g("add", "-A");
    g("commit", "-qm", "base");
    g("switch", "-qc", "up");
    // Upstream changes a require.
    write(
      from,
      file("instant", { 3: "            [instant.flags :as flags]))" }),
    );
    g("add", "-A");
    g("commit", "-qm", "upstream");
    g("switch", "-q", "main");
    // SidekickDB moved and renamed the file, and edits another line.
    g("mv", "server/src/instant", "server/src/sidekick");
    write(to, file("sidekick", { 15: "line fifteen, SidekickDB" }));
    g("add", "-A");
    g("commit", "-qm", "move");
    gitTry(
      ["-c", "merge.renames=false", "merge", "--no-ff", "--no-commit", "up"],
      { cwd: root },
    );
    const stages = unmerged(root).get(from);
    assert.deepEqual([...stages].sort(), [1, 3]);
    const r = withTmp((tmp) => mergeMovedFile({ root, from, stages, tmp }));
    assert.equal(r.status, "resolved");
    assert.equal(r.to, to);
    assert.equal(
      fs.readFileSync(path.join(root, to), "utf8"),
      file("sidekick", {
        3: "            [sidekick.flags :as flags]))",
        15: "line fifteen, SidekickDB",
      }),
    );
    assert.equal(unmerged(root).size, 0);
    assert.ok(!fs.existsSync(path.join(root, from)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
