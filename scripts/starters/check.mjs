#!/usr/bin/env node
// SidekickDB: scaffolds one create-sidekick-app starter the way a user gets
// it, from packages built from this checkout, and runs the starter's own
// checks. Used by .github/workflows/sidekick-starters.yml, one matrix job per
// starter.
//
//   node scripts/starters/check.mjs list --cli <create-sidekick-app dist/index.js>
//       Prints the starters the CLI offers (its `--base` choices) as JSON.
//
//   node scripts/starters/check.mjs run --starter <name> --tarballs <dir> [--work <dir>]
//       <dir> is the output of `client/scripts/sidekick-release-npm.mjs pack`
//       (tarballs and manifest.json). In a new directory under --work (default:
//       a temporary directory) it:
//         1. installs create-sidekick-app from its tarball with npm, every
//            @sidekickdb/* package overridden to its tarball (the registry
//            lags main);
//         2. fails (and goes on) when a @sidekickdb/* dependency of the
//            starter is not `latest`, then points them at the
//            tarballs too (dependencies and npm/bun `overrides`), in the
//            installed package's template/base/<starter>/package.json;
//         3. runs `create-sidekick-app -b <starter> --yes --no-git` against a
//            stand-in server on 127.0.0.1 that answers the one request the
//            scaffold makes (POST /dash/apps/ephemeral) with a made-up app id
//            and token. The CLI then runs the real install with the package
//            manager it picks (npm, or bun for bun-react);
//         4. checks that every installed @sidekickdb/* package came from a
//            tarball, not from the registry;
//         5. runs the checks the project defines: build, type check
//            (`typecheck` or `type-check` script; else, when there is a
//            tsconfig.json, `tsc -b --noEmit` if it has `references` (a root
//            config with only references gives plain `tsc --noEmit` nothing
//            to check), otherwise `tsc --noEmit`), lint, and
//            `prettier --check .` when
//            the starter uses Prettier, with one line for each of those the
//            project does not have. Build runs first: Next.js writes the
//            types the type check reads.
//       Exits 1 when any step fails, after running every check.

import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CHECK_TIMEOUT_MS = 15 * 60 * 1000;
const DEP_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"];

// The `--base` choices in the CLI's help text.
export function parseStarters(help) {
  const m = help.replace(/\s+/g, " ").match(/--base <template>.*?\(choices: ([^)]*)\)/);
  if (!m) throw new Error("no `--base` choices in the create-sidekick-app help");
  const names = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  if (!names.length) throw new Error("the `--base` choices are empty");
  return names;
}

// name -> absolute tarball path, from the pack manifest.
export function readTarballs(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  return new Map(m.packages.map((p) => [p.name, path.resolve(dir, p.file)]));
}

// The package.json with every @sidekickdb/* dependency pointing at its
// tarball, and an override per @sidekickdb/* tarball so that packages
// depending on each other resolve to the tarballs too. npm wants a direct
// dependency and its override to have the same spec.
export function pointAtTarballs(pkg, tarballs) {
  const out = structuredClone(pkg);
  const overrides = { ...(out.overrides || {}) };
  for (const [name, file] of tarballs)
    if (name.startsWith("@sidekickdb/")) overrides[name] = `file:${file}`;
  for (const field of DEP_FIELDS)
    for (const name of Object.keys(out[field] || {}))
      if (overrides[name] && name.startsWith("@sidekickdb/"))
        out[field][name] = overrides[name];
  out.overrides = overrides;
  return out;
}

// The starter's @sidekickdb/* dependencies that are not `latest`. A new
// project should get the current SDK; this check installs the tarballs
// whatever the range, so it would hide a stale pin.
export function nonLatestPins(pkg) {
  return DEP_FIELDS.flatMap((field) =>
    Object.entries(pkg[field] || {})
      .filter(([name, spec]) => name.startsWith("@sidekickdb/") && spec !== "latest")
      .map(([name, spec]) => `${field}.${name} is ${JSON.stringify(spec)}, not "latest"`),
  );
}

const CHECK_KINDS = {
  build: "no build script",
  typecheck: "no typecheck or type-check script and no tsconfig.json",
  lint: "no lint script",
  prettier: "no Prettier in the project",
};

// One line per kind of check the project does not have.
export function skippedChecks(checks) {
  return Object.entries(CHECK_KINDS)
    .filter(([kind]) => !checks.some((c) => c.name === kind))
    .map(([kind, why]) => `${kind}: skipped, ${why}`);
}

const hasPrettier = (pkg, files) =>
  DEP_FIELDS.some((f) => pkg[f]?.prettier) ||
  files.some((f) => /^\.prettierrc/.test(f) || /^prettier\.config\./.test(f));

// [{ name, cmd, args }] for a scaffolded project. `files` are the names in
// the project root, `pm` the package manager that installed it, `tsconfig`
// the text of its tsconfig.json (if any). The job output names each
// check with the command it ran.
export function plannedChecks(pkg, files, pm, tsconfig = "") {
  const scripts = pkg.scripts || {};
  const run = (name, script) => ({ name, cmd: pm, args: ["run", script] });
  const bin = (name, b, args) => ({ name, cmd: path.join("node_modules", ".bin", b), args });
  const checks = [];
  if (scripts.build) checks.push(run("build", "build"));
  if (scripts.typecheck) checks.push(run("typecheck", "typecheck"));
  else if (scripts["type-check"]) checks.push(run("typecheck", "type-check"));
  else if (files.includes("tsconfig.json"))
    checks.push(
      /"references"\s*:/.test(tsconfig)
        ? bin("typecheck", "tsc", ["-b", "--noEmit"])
        : bin("typecheck", "tsc", ["--noEmit"]),
    );
  if (scripts.lint) checks.push(run("lint", "lint"));
  if (hasPrettier(pkg, files)) checks.push(bin("prettier", "prettier", ["--check", "."]));
  return checks;
}

// Problems with where the installed @sidekickdb/* packages came from, read
// from the lockfile the install wrote. Empty when all came from tarballs.
export function registryLeaks(projectDir, tarballs) {
  const ours = [...tarballs.keys()].filter((n) => n.startsWith("@sidekickdb/"));
  const npmLock = path.join(projectDir, "package-lock.json");
  const bunLock = path.join(projectDir, "bun.lock");
  if (fs.existsSync(npmLock)) {
    const lock = JSON.parse(fs.readFileSync(npmLock, "utf8"));
    return Object.entries(lock.packages || {})
      .filter(([p]) => ours.some((n) => p === `node_modules/${n}` || p.endsWith(`/node_modules/${n}`)))
      .filter(([, e]) => !(e.resolved || "").startsWith("file:"))
      .map(([p, e]) => `${p} resolved from ${e.resolved || "(no resolved field)"}`);
  }
  if (fs.existsSync(bunLock)) {
    // bun.lock is JSONC. Each package entry starts `"<key>": ["<name>@<spec>"`;
    // the key is the name, or `<parent>/<name>` for a copy nested under
    // another package (`"debug/ms": ["ms@2.0.0", ...]`). The name comes from
    // the value, so nested copies count too.
    const text = fs.readFileSync(bunLock, "utf8");
    const leaks = [];
    for (const m of text.matchAll(/"([^"]+)": \["(@sidekickdb\/[^@"]+)@([^"]*)"/g))
      if (!m[3].endsWith(".tgz"))
        leaks.push(`${m[1]} resolved as ${m[2]}@${m[3]}`);
    return leaks;
  }
  return ["no package-lock.json or bun.lock after the install"];
}

// A stand-in for the SidekickDB server: the scaffold's only request is the
// temporary app it links the project to.
function startStandInServer() {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      console.log(`[stand-in server] ${req.method} ${req.url}`);
      if (req.method === "POST" && req.url === "/dash/apps/ephemeral") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            app: { id: crypto.randomUUID(), "admin-token": crypto.randomUUID() },
          }),
        );
      } else {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "not served by the stand-in server" }));
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(server)),
  );
}

const inCI = Boolean(process.env.GITHUB_ACTIONS);
const group = (title) => console.log(inCI ? `::group::${title}` : `\n== ${title}`);
const endGroup = () => inCI && console.log("::endgroup::");

// The environment for every command: no package manager user agent (it
// would change the CLI's choice), no telemetry, no prompts.
function childEnv(extra = {}) {
  const env = { ...process.env, CI: "1", NEXT_TELEMETRY_DISABLED: "1", ...extra };
  delete env.npm_config_user_agent;
  return env;
}

function runSync(cmd, args, cwd, env = childEnv()) {
  const r = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: ["ignore", "inherit", "inherit"],
    timeout: CHECK_TIMEOUT_MS,
  });
  if (r.error) return `${cmd} ${args.join(" ")}: ${r.error.message}`;
  if (r.status !== 0) return `${cmd} ${args.join(" ")} exited with ${r.status ?? r.signal}`;
  return null;
}

// Async, so the stand-in server in this process keeps answering.
function runAsync(cmd, args, cwd, env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "inherit", "inherit"] });
    const timer = setTimeout(() => child.kill("SIGTERM"), CHECK_TIMEOUT_MS);
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve(`${cmd}: ${e.message}`);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      resolve(code === 0 ? null : `${cmd} ${args.join(" ")} exited with ${code ?? signal}`);
    });
  });
}

const readJSON = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJSON = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2) + "\n");

async function runStarter({ starter, tarballsDir, work }) {
  const tarballs = readTarballs(tarballsDir);
  const cliTarball = tarballs.get("create-sidekick-app");
  if (!cliTarball) throw new Error("no create-sidekick-app tarball in the manifest");
  const dir = fs.mkdtempSync(path.join(work || os.tmpdir(), `sk-starter-${starter}-`));
  const results = [];
  const step = async (name, fn) => {
    group(name);
    const error = await fn();
    endGroup();
    results.push({ name, error });
    if (error) console.log(`${inCI ? "::error::" : "FAILED: "}${starter} ${name}: ${error}`);
    return !error;
  };

  const cliDir = path.join(dir, "cli");
  const ok = await step("install create-sidekick-app from its tarball", () => {
    fs.mkdirSync(cliDir);
    writeJSON(
      path.join(cliDir, "package.json"),
      pointAtTarballs(
        { private: true, dependencies: { "create-sidekick-app": `file:${cliTarball}` } },
        tarballs,
      ),
    );
    return runSync("npm", ["install", "--no-audit", "--no-fund"], cliDir);
  });

  const cliPkg = path.join(cliDir, "node_modules", "create-sidekick-app");
  const appName = `${starter}-app`;
  const projectDir = path.join(dir, appName);
  const scaffolded =
    ok &&
    (await step(`scaffold ${starter} (includes the install)`, async () => {
      const templatePkg = path.join(cliPkg, "template", "base", starter, "package.json");
      if (!fs.existsSync(templatePkg))
        return `create-sidekick-app has no bundled starter ${starter}`;
      const pins = nonLatestPins(readJSON(templatePkg));
      if (pins.length) {
        const error = `users would get a different SDK version than this check installs: ${pins.join("; ")}`;
        results.push({ name: "@sidekickdb dependencies are latest", error });
        console.log(`${inCI ? "::error::" : "FAILED: "}${starter} ${error}`);
      }
      writeJSON(templatePkg, pointAtTarballs(readJSON(templatePkg), tarballs));
      const server = await startStandInServer();
      try {
        const env = childEnv({
          SIDEKICK_CLI_API_URI: `http://127.0.0.1:${server.address().port}`,
        });
        return await runAsync(
          process.execPath,
          [path.join(cliPkg, "dist", "index.js"), "-b", starter, "--yes", "--no-git", appName],
          dir,
          env,
        );
      } finally {
        server.close();
      }
    }));

  if (scaffolded) {
    await step("installed @sidekickdb packages come from the tarballs", () => {
      const leaks = registryLeaks(projectDir, tarballs);
      const modules = path.join(projectDir, "node_modules");
      const installed = path.join(modules, "@sidekickdb");
      console.log(`node_modules has ${fs.existsSync(modules) ? fs.readdirSync(modules).length : 0} entries`);
      for (const n of fs.existsSync(installed) ? fs.readdirSync(installed) : [])
        console.log(`@sidekickdb/${n}@${readJSON(path.join(installed, n, "package.json")).version}`);
      return leaks.length ? leaks.join("\n") : null;
    });
    const pkg = readJSON(path.join(projectDir, "package.json"));
    // The CLI installs with npm, and with bun for bun-react.
    const pm = fs.existsSync(path.join(projectDir, "bun.lock")) ? "bun" : "npm";
    const tsconfigFile = path.join(projectDir, "tsconfig.json");
    const tsconfig = fs.existsSync(tsconfigFile) ? fs.readFileSync(tsconfigFile, "utf8") : "";
    const checks = plannedChecks(pkg, fs.readdirSync(projectDir), pm, tsconfig);
    for (const line of skippedChecks(checks)) {
      console.log(line);
      results.push({ name: line, skipped: true });
    }
    for (const c of checks)
      await step(`${c.name}: ${[path.basename(c.cmd), ...c.args].join(" ")}`, () =>
        runSync(c.cmd, c.args, projectDir),
      );
  }

  console.log(`\n${starter}:`);
  for (const r of results)
    console.log(`  ${r.error ? "FAIL" : r.skipped ? "--  " : "ok  "} ${r.name}`);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### ${starter}\n\n| step | result |\n|---|---|\n` +
        results.map((r) => `| ${r.name} | ${r.error ? "failed" : r.skipped ? "not run" : "passed"} |`).join("\n") +
        "\n",
    );
  return results.every((r) => !r.error);
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  const opt = (f) => {
    const i = rest.indexOf(f);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  if (cmd === "list") {
    const cli = opt("--cli");
    if (!cli) throw new Error("list needs --cli <dist/index.js>");
    const r = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8", env: childEnv() });
    if (r.status !== 0) throw new Error(`create-sidekick-app --help failed:\n${r.stderr}`);
    console.log(JSON.stringify(parseStarters(r.stdout)));
    return;
  }
  if (cmd === "run") {
    const starter = opt("--starter");
    const tarballsDir = opt("--tarballs");
    if (!starter || !tarballsDir) throw new Error("run needs --starter <name> --tarballs <dir>");
    if (!(await runStarter({ starter, tarballsDir, work: opt("--work") }))) process.exit(1);
    return;
  }
  console.error(
    "usage: check.mjs list --cli <dist/index.js> | run --starter <name> --tarballs <dir> [--work <dir>]",
  );
  process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
