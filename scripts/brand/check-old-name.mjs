#!/usr/bin/env node
// SidekickDB: fails when the old project name appears in a tracked path or in
// tracked text outside old-name-allowlist.txt, or one of the names derived
// from it (the query and transaction languages, the example app) outside
// derived-name-allowlist.txt.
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
// What counts as a derived name: the five letters of DERIVED below followed
// by "ql", "ml", "tx" or "reddit", in any letter case and inside longer
// identifiers. The library instaparse and words such as "install" or
// "instance" are not matches; the old name itself is the first term's.
//
// Each term has its own allowlist in the same format. Entries are read in
// order; the first entry that covers a match decides:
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
// An allowlist file is not checked against its own term, since its globs may
// have to spell the paths they allow. Binary files are checked by path only.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Spelled in two parts so this file passes its own check.
export const OLD_NAME = "ins" + "tant";
const EXCEPT = "(?!iat|aneous)";
export const oldNameRe = () => new RegExp(OLD_NAME + EXCEPT, "gi");

// Spelled in parts for the same reason; also valid for git grep -E.
export const DERIVED = "ins" + "ta" + "(ql|ml|tx|reddit)";
export const derivedNameRe = () => new RegExp(DERIVED, "gi");

export const ALLOWLIST_FILE = "scripts/brand/old-name-allowlist.txt";
export const DERIVED_ALLOWLIST_FILE = "scripts/brand/derived-name-allowlist.txt";

export const TERMS = [
  {
    label: "Old name",
    re: oldNameRe,
    grep: ["-e", OLD_NAME],
    allowlist: ALLOWLIST_FILE,
    advice: [
      "The old name is being removed from this repository:",
      "use the SidekickDB name. If the old name really has to stay, propose it to the",
      "planner; do not add an entry to the allowlist yourself.",
    ],
  },
  {
    label: "Derived names",
    re: derivedNameRe,
    grep: ["-E", "-e", DERIVED],
    allowlist: DERIVED_ALLOWLIST_FILE,
    advice: [
      "The query and transaction language names are being renamed to SideQL, SideML",
      "and sidetx, the example app to SideReddit (UPSTREAM.md, \"SideQL rename\"). Use",
      "the new name; for upstream's side of a sync, add a rule to",
      "scripts/upstream/rename.mjs. Do not add an entry to the allowlist; propose an",
      "exception to the planner.",
    ],
  },
];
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
export function parseAllowlist(text, file = ALLOWLIST_FILE) {
  const entries = [];
  const errors = [];
  let layer = null;
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    const where = `${file}:${i + 1}`;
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
      allowed: new Set(),
    });
  });
  return { entries, errors };
}

function covers(entry, text, start, length) {
  if (!entry.re) return true;
  entry.re.lastIndex = 0;
  for (let m; (m = entry.re.exec(text)); ) {
    if (m.index <= start && start + length <= m.index + m[0].length)
      return true;
    if (m[0] === "") entry.re.lastIndex++;
  }
  return false;
}

// files: tracked paths. lines: { file, line, text } for every tracked text
// line that may hold the term (TERMS[0], the old name, by default).
export function check({ files, lines, entries, term = TERMS[0] }) {
  const findings = [];
  const decide = (kinds, file, text, m, at) => {
    for (const e of entries) {
      if (!kinds.includes(e.kind) || !e.globRe.test(file)) continue;
      if (!covers(e, text, m.index, m[0].length)) continue;
      e.hits++;
      e.allowed.add(at);
      if (isDone(e.kind))
        findings.push(`${at}: this name is finished (${e.layer}), it is back`);
      return;
    }
    findings.push(`${at}: not in the allowlist`);
  };

  for (const file of files) {
    if (file === term.allowlist) continue;
    for (const m of file.matchAll(term.re()))
      decide(["done-path", "path"], file, file, m, `${file} (path)`);
  }
  for (const { file, line, text } of lines) {
    if (file === term.allowlist) continue;
    for (const m of text.matchAll(term.re()))
      decide(["done-text", "text"], file, text, m, `${file}:${line}`);
  }
  const stale = entries
    .filter((e) => !isDone(e.kind) && e.hits === 0)
    .map(
      (e) =>
        `${term.allowlist}:${e.line}: covers nothing any more, ` +
        (e.re ? `change its kind to done-${e.kind}` : "delete the entry"),
    );
  return { findings, stale };
}

// Against the allowlist of a base commit: every regex entry must still be
// there, as it was or done, and the entries both lists have must be in the
// same order (a done entry moved below a broader entry would do nothing).
// Entries the base does not have are returned as notes: they are visible in
// review, where the planner's word for them is checked.
export function compareWithBase(baseEntries, entries, file = ALLOWLIST_FILE) {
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
        `${file}: the entry "${was}" is gone; a regex entry is kept and its kind changed to done-${scope(b)}`,
      );
    else if (e && isDone(b.kind) && !isDone(e.kind))
      problems.push(
        `${file}: the entry "${was}" was done and allows the name again`,
      );
  }
  const kept = baseEntries.filter((b) => now.has(key(b))).map(key);
  const same = entries.filter((e) => before.has(key(e)));
  const moved = same.find((e, i) => key(e) !== kept[i]);
  if (moved)
    problems.push(
      `${file}:${moved.line}: entries are not in the order of the base's list; keep the order, it decides which entry covers a match`,
    );
  const notes = entries
    .filter((e) => !before.has(key(e)))
    .map(
      (e) =>
        `${file}:${e.line}: entry is not in the base's list (${e.kind} | ${e.glob} | ${e.pattern})`,
    );
  return { problems, notes };
}

export function readRepo(root, term = TERMS[0]) {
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
    out = git("grep", "-n", "-I", "-i", "-z", ...term.grep);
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
function allowlistAt(root, commit, file) {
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
  const listed = git("ls-tree", "--name-only", commit, "--", file);
  return listed.trim() ? git("show", `${commit}:${file}`) : "";
}

// A missing allowlist allows nothing.
function checkTerm(root, term, { report, base }) {
  const file = path.join(root, term.allowlist);
  const { entries, errors } = parseAllowlist(
    fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "",
    term.allowlist,
  );
  const out = [];
  if (base) {
    const text = allowlistAt(root, base, term.allowlist);
    if (text === null) errors.push(`--base ${base}: no such commit here`);
    else if (text) {
      const cmp = compareWithBase(
        parseAllowlist(text, term.allowlist).entries,
        entries,
        term.allowlist,
      );
      errors.push(...cmp.problems);
      out.push(...cmp.notes.map((n) => `Note: ${n}`));
    }
  }
  const { findings, stale } = check({ ...readRepo(root, term), entries, term });
  const allowed = new Set(entries.flatMap((e) => [...e.allowed]));
  const count = (set) => {
    const paths = [...set].filter((a) => a.endsWith(" (path)")).length;
    return `${set.size - paths} line(s) and ${paths} path(s)`;
  };
  if (report) {
    out.push(`${term.label} (${term.allowlist}):`);
    for (const e of entries)
      out.push(
        `${String(e.hits).padStart(6)}  ${e.kind}  ${e.glob}  ${e.pattern}  [${e.layer}]`,
      );
    for (const layer of new Set(entries.map((e) => e.layer)))
      out.push(
        `        [${layer}]: ${count(new Set(entries.filter((e) => e.layer === layer).flatMap((e) => [...e.allowed])))}`,
      );
  }
  const problems = [...errors, ...findings, ...stale];
  if (problems.length) {
    out.push(...problems.slice(0, 200));
    if (problems.length > 200) out.push(`... and ${problems.length - 200} more`);
    out.push("", `${problems.length} problem(s). ${term.advice.join("\n")}`);
  } else {
    const total = entries.reduce((n, e) => n + e.hits, 0);
    out.push(
      `${term.label}: ${total} allowed match(es) on ${count(allowed)}, none outside the allowlist.`,
    );
  }
  return { ok: problems.length === 0, output: out.join("\n") };
}

export function run(root, { report = false, base = null } = {}) {
  const results = TERMS.map((term) => checkTerm(root, term, { report, base }));
  return {
    ok: results.every((r) => r.ok),
    output: results.map((r) => r.output).join("\n"),
  };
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
