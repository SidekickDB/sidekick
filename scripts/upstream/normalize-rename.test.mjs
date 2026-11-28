// Run with: node --test scripts/upstream/*.test.mjs
// Path rules (PATH_RENAMES) in a real merge, in a temporary repository.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkOldPaths } from "./check.mjs";
import { git, gitTry, lines } from "./git.mjs";
import { mergeMovedFile, moveOldPaths } from "./normalize-rename.mjs";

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
