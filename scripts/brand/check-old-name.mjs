#!/usr/bin/env node
// SidekickDB: fails when the old project name appears in a tracked path or in
// tracked text outside old-name-allowlist.txt.
//
//   node scripts/brand/check-old-name.mjs            check, exit 1 on a finding
//   node scripts/brand/check-old-name.mjs --report   also print hits per entry
//
// What counts as the old name: the seven letters below in any letter case,
// except inside "instantiate"-like and "instantaneous"-like words, which never
// mean the name. Everything else is a match, "instantly" and the plain English
// word included.
//
// Rules, in old-name-allowlist.txt order (the first entry that covers a match
// decides):
//   path  <glob> [<regex>]   allows the old name in the path of a file
//   text  <glob> [<regex>]   allows the old name in the lines of a file
//                            (with a regex: only where a regex match, in the
//                            path or in the line, contains the old name)
//   done  <glob> <regex>     a finished layer: such a match fails even when a
//                            later, broader entry would allow it
// A match that no entry covers fails. So does a `path` or `text` entry that
// covers nothing: delete it, the allowlist only shrinks.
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
const KINDS = ["path", "text", "done"];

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

// One entry per line, fields separated by " | ":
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
    if (kind === "done" && pattern === "-")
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
      if (e.kind === "done")
        findings.push(`${at}: back after its layer was finished (${e.layer})`);
      return;
    }
    findings.push(`${at}: not in the allowlist`);
  };

  for (const file of files) {
    if (file === ALLOWLIST_FILE) continue;
    for (const m of file.matchAll(oldNameRe()))
      decide(["path"], file, file, m.index, `${file} (path)`);
  }
  for (const { file, line, text } of lines) {
    if (file === ALLOWLIST_FILE) continue;
    for (const m of text.matchAll(oldNameRe()))
      decide(["done", "text"], file, text, m.index, `${file}:${line}`);
  }
  const stale = entries
    .filter((e) => e.kind !== "done" && e.hits === 0)
    .map(
      (e) =>
        `${ALLOWLIST_FILE}:${e.line}: covers nothing any more, delete the entry`,
    );
  return { findings, stale };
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

export function run(root, { report = false } = {}) {
  const { entries, errors } = parseAllowlist(
    fs.readFileSync(path.join(root, ALLOWLIST_FILE), "utf8"),
  );
  const { findings, stale } = check({ ...readRepo(root), entries });
  const out = [];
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
  const { ok, output } = run(path.resolve(here, "../.."), {
    report: process.argv.includes("--report"),
  });
  console.log(output);
  process.exit(ok ? 0 : 1);
}
