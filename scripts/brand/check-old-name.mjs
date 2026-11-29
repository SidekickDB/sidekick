#!/usr/bin/env node
// SidekickDB: fails when the old project name appears in a tracked path or in
// tracked text outside old-name-allowlist.txt.
//
//   node scripts/brand/check-old-name.mjs            check, exit 1 on a finding
//   node scripts/brand/check-old-name.mjs --report   also print hits per entry
//   node scripts/brand/check-old-name.mjs --base <commit>
//                                  also compare the allowlist with that commit's
//
// What counts as the old name: the seven letters below in any letter case,
// except inside "instantiate"-like and "instantaneous"-like words, which never
// mean the name. Everything else is a match, the adverb ending in "ly" and
// the plain English word included.
//
// Entries of old-name-allowlist.txt, read in order; the first entry that
// covers a match decides:
//   path  <glob> [<regex>]   allows the old name in the path of a file
//   text  <glob> [<regex>]   allows the old name in the lines of a file
//   done-path, done-text  <glob> <regex>
//                            a finished name: such a match fails
// A regex is tested against the path (path, done-path) or the line (text,
// done-text) and covers only an old name that one of its matches contains.
// A match that no entry covers fails.
//
// The allowlist only shrinks, in two ways:
//   - An entry without a regex that covers nothing fails the check: delete it.
//   - An entry with a regex names something that cuts across directories, and
//     broader entries further down would cover the same matches. So it is
//     never deleted: when its last match is gone, change its kind to
//     done-path or done-text and leave it where it is, above the broader
//     entries. The check fails while such an entry covers nothing, and with
//     --base it fails when a regex entry of that commit is gone, a done
//     entry was turned back, or entries changed their order. Changing a kind
//     to done is not adding an entry. Entries the base does not have are
//     printed as notes for the review.
//
// The allowlist file is not checked against itself, since its globs have to
// spell the paths they allow. Binary files are checked by path only.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Spelled in two parts so this file passes its own check.
export const OLD_NAME = "ins" + "tant";
const EXCEPT = "(?!iat|aneous)";
export const oldNameRe = () => new RegExp(OLD_NAME + EXCEPT, "gi");

export const ALLOWLIST_FILE = "scripts/brand/old-name-allowlist.txt";
const KINDS = ["path", "text", "done-path", "done-text"];
const isDone = (kind) => kind.startsWith("done-");

export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

// One entry per line, fields separated by " | " (so a regex cannot contain
// that sequence; write "\x20|\x20" if one ever has to):
//   kind | glob | regex or "-" | layer | reason
// "## <layer>: <the card that removes it>" starts a layer, and every entry
// under it repeats the layer's name; other "#" lines and blank lines are
// comments.
export function parseAllowlist(text) {
  const entries = [];
  const errors = [];
  let layer = null;
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    const where = `${ALLOWLIST_FILE}:${i + 1}`;
    if (line.startsWith("## "))
      return void (layer = line.slice(3).split(":")[0].trim());
    if (!line || line.startsWith("#")) return;
    const f = line.split(" | ").map((s) => s.trim());
    const [kind, glob, pattern, name, reason] = f;
    if (f.length !== 5) return errors.push(`${where}: expected 5 fields`);
    if (!KINDS.includes(kind)) errors.push(`${where}: unknown kind "${kind}"`);
    if (name !== layer)
      errors.push(`${where}: layer "${name}" is not the heading it is under`);
    if (!reason) errors.push(`${where}: a reason is required`);
    if (KINDS.includes(kind) && isDone(kind) && pattern === "-")
      errors.push(`${where}: a done entry needs a regex`);
    let re = null;
    if (pattern !== "-") {
      try {
        re = new RegExp(pattern, "g");
      } catch (e) {
        return errors.push(`${where}: ${e.message}`);
      }
    }
    entries.push({
      kind,
      glob,
      globRe: globToRegExp(glob),
      pattern,
      re,
      reason,
      layer,
      line: i + 1,
      hits: 0,
    });
  });
  return { entries, errors };
}

function covers(entry, text, start) {
  if (!entry.re) return true;
  entry.re.lastIndex = 0;
  for (let m; (m = entry.re.exec(text)); ) {
    if (m.index <= start && start + OLD_NAME.length <= m.index + m[0].length)
      return true;
    if (m[0] === "") entry.re.lastIndex++;
  }
  return false;
}

// files: tracked paths. lines: { file, line, text } for every tracked text
// line that may hold the old name.
export function check({ files, lines, entries }) {
  const findings = [];
  const decide = (kinds, file, text, start, at) => {
    for (const e of entries) {
      if (!kinds.includes(e.kind) || !e.globRe.test(file)) continue;
      if (!covers(e, text, start)) continue;
      e.hits++;
      if (isDone(e.kind))
        findings.push(`${at}: this name is finished (${e.layer}), it is back`);
      return;
    }
    findings.push(`${at}: not in the allowlist`);
  };

  for (const file of files) {
    if (file === ALLOWLIST_FILE) continue;
    for (const m of file.matchAll(oldNameRe()))
      decide(["done-path", "path"], file, file, m.index, `${file} (path)`);
  }
  for (const { file, line, text } of lines) {
    if (file === ALLOWLIST_FILE) continue;
    for (const m of text.matchAll(oldNameRe()))
      decide(["done-text", "text"], file, text, m.index, `${file}:${line}`);
  }
  const stale = entries
    .filter((e) => !isDone(e.kind) && e.hits === 0)
    .map(
      (e) =>
        `${ALLOWLIST_FILE}:${e.line}: covers nothing any more, ` +
        (e.re ? `change its kind to done-${e.kind}` : "delete the entry"),
    );
  return { findings, stale };
}

// Against the allowlist of a base commit: every regex entry must still be
// there, as it was or done, and the entries both lists have must be in the
// same order (a done entry moved below a broader entry would do nothing).
// Entries the base does not have are returned as notes: they are visible in
// review, where the planner's word for them is checked.
export function compareWithBase(baseEntries, entries) {
  const scope = (e) => e.kind.replace("done-", "");
  const key = (e) => `${scope(e)} | ${e.glob} | ${e.pattern}`;
  const now = new Map(entries.map((e) => [key(e), e]));
  const before = new Map(baseEntries.map((e) => [key(e), e]));
  const problems = [];
  for (const b of baseEntries) {
    const e = now.get(key(b));
    const was = `${b.kind} | ${b.glob} | ${b.pattern}`;
    if (!e && b.re)
      problems.push(
        `${ALLOWLIST_FILE}: the entry "${was}" is gone; a regex entry is kept and its kind changed to done-${scope(b)}`,
      );
    else if (e && isDone(b.kind) && !isDone(e.kind))
      problems.push(
        `${ALLOWLIST_FILE}: the entry "${was}" was done and allows the name again`,
      );
  }
  const kept = baseEntries.filter((b) => now.has(key(b))).map(key);
  const same = entries.filter((e) => before.has(key(e)));
  const moved = same.find((e, i) => key(e) !== kept[i]);
  if (moved)
    problems.push(
      `${ALLOWLIST_FILE}:${moved.line}: entries are not in the order of the base's list; keep the order, it decides which entry covers a match`,
    );
  const notes = entries
    .filter((e) => !before.has(key(e)))
    .map(
      (e) =>
        `${ALLOWLIST_FILE}:${e.line}: entry is not in the base's list (${e.kind} | ${e.glob} | ${e.pattern})`,
    );
  return { problems, notes };
}

export function readRepo(root) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1 << 30,
    });
  const files = git("ls-files", "-z").split("\0").filter(Boolean);
  const lines = [];
  let out = "";
  try {
    // -I skips binary files; -z puts NUL after the path and the line number.
    out = git("grep", "-n", "-I", "-i", "-z", "-e", OLD_NAME);
  } catch (e) {
    if (e.status !== 1) throw e; // 1: no match
  }
  for (const row of out.split("\n")) {
    if (!row) continue;
    const a = row.indexOf("\0");
    const b = row.indexOf("\0", a + 1);
    lines.push({
      file: row.slice(0, a),
      line: Number(row.slice(a + 1, b)),
      text: row.slice(b + 1),
    });
  }
  return { files, lines };
}

// The base's allowlist; "" when that commit has none yet. A commit that
// cannot be read is an error, so a shallow checkout cannot switch this off.
function allowlistAt(root, commit) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  try {
    git("rev-parse", "--verify", "--quiet", `${commit}^{commit}`);
  } catch {
    return null;
  }
  const listed = git("ls-tree", "--name-only", commit, "--", ALLOWLIST_FILE);
  return listed.trim() ? git("show", `${commit}:${ALLOWLIST_FILE}`) : "";
}

export function run(root, { report = false, base = null } = {}) {
  const { entries, errors } = parseAllowlist(
    fs.readFileSync(path.join(root, ALLOWLIST_FILE), "utf8"),
  );
  const out = [];
  if (base) {
    const text = allowlistAt(root, base);
    if (text === null) errors.push(`--base ${base}: no such commit here`);
    else if (text) {
      const cmp = compareWithBase(parseAllowlist(text).entries, entries);
      errors.push(...cmp.problems);
      out.push(...cmp.notes.map((n) => `Note: ${n}`));
    }
  }
  const { findings, stale } = check({ ...readRepo(root), entries });
  if (report) {
    for (const e of entries)
      out.push(
        `${String(e.hits).padStart(6)}  ${e.kind}  ${e.glob}  ${e.pattern}  [${e.layer}]`,
      );
  }
  const problems = [...errors, ...findings, ...stale];
  if (problems.length) {
    out.push(...problems.slice(0, 200));
    if (problems.length > 200) out.push(`... and ${problems.length - 200} more`);
    out.push(
      "",
      `${problems.length} problem(s). The old name is being removed from this repository:`,
      "use the SidekickDB name. If the old name really has to stay, propose it to the",
      "planner; do not add an entry to the allowlist yourself.",
    );
  } else {
    const total = entries.reduce((n, e) => n + e.hits, 0);
    out.push(`Old name: ${total} allowed match(es), none outside the allowlist.`);
  }
  return { ok: problems.length === 0, output: out.join("\n") };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--base");
  const { ok, output } = run(path.resolve(here, "../.."), {
    report: process.argv.includes("--report"),
    base: at > 0 ? process.argv[at + 1] : null,
  });
  console.log(output);
  process.exit(ok ? 0 : 1);
}
