// Two-node smoke test: two server nodes against one Postgres, found by each
// other the way the replicas of self-hosting/swarm.yml are, then smoke.mjs
// from clients pinned to each node. Meant for a disposable machine (the
// GitHub Actions workflow .github/workflows/sidekick-two-node-smoke.yml): it
// builds an image, starts and deletes containers and volumes.
//
//   node scripts/smoke/two-node/run.mjs [--out two-node-out] [--skip-build]
//     [--restart] [--upgrade-from <image>] [--project <name>]
//
// 1. Builds the server image (server/Dockerfile.self-hosted) as
//    sidekick-smoke/server:local, unless --skip-build.
// 2. Writes an env file from self-hosting/.env.example with generated
//    secrets, and one override.edn with `start.sh generate-override-config`
//    (how the docs say to share it between servers).
// 3. `docker compose up` of self-hosting/docker-compose.yml plus
//    compose.two-node.yml: postgres, storage, createbuckets and two server
//    containers. The dashboard is not started.
// 4. Waits until both nodes answer GET /, checks that Postgres answers
//    `show jit` with `off` and that the backups bucket has the lifecycle rule
//    createbuckets sets (read back with `rc`, and applied to a tagged probe
//    file), then runs smoke.mjs with one node as A and the other as B.
// 5. With --restart, restarts node A, waits for it, and runs smoke.mjs again.
//
// With --upgrade-from <image>, step 3 first starts both nodes from <image>
// (a released server) with the database, user and bucket names a deployment
// from before the SQL rename has, writes an app's data (upgrade-data.mjs)
// with @sidekickdb/core built at the commit of <image>'s
// org.opencontainers.image.revision label (released-client.mjs; fails when
// the image has none),
// puts a probe file in each bucket and counts the rows of every table named
// for the old project. It then stops the server, runs the upgrade
// steps of self-hosting/UPGRADE.md ("Renaming the database, user and
// buckets"), and starts the built image with the new names. It checks that
// the migrations ran to the latest one and left nothing named for the old
// project, that
// the row counts are the same under the new names, that the new server
// returns the app's data and that both probe files, with their tags, are in
// the new buckets, that the seeded users have their sidekick.invalid
// addresses (migration 128) with dashboard login disabled, and that a
// temporary app belongs to the seeded creator. Reading the data after the
// upgrade, and every later step, uses the client built from this checkout.
// Steps 4 and 5 then run against the upgraded stack.
//
// Writes <out>/result.json, and <out>/logs.txt with every container's log.
// On failure it also prints the last lines of each server node's log.
// Exits 1 if a step or check failed.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { releasedClient } from "./released-client.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");

const { values: args } = parseArgs({
  options: {
    out: { type: "string", default: path.join(root, "two-node-out") },
    "skip-build": { type: "boolean", default: false },
    restart: { type: "boolean", default: false },
    "ready-timeout-s": { type: "string", default: "420" },
    "upgrade-from": { type: "string" },
    project: { type: "string", default: "sidekicktwonode" },
    "server-image": { type: "string", default: "sidekick-smoke/server:local" },
  },
});

const project = args.project;
const serverImage = args["server-image"];
const registryServices = ["postgres", "storage", "createbuckets"];
const composeFiles = [
  path.join(root, "self-hosting/docker-compose.yml"),
  path.join(here, "compose.two-node.yml"),
];
const out = path.resolve(args.out);
fs.mkdirSync(out, { recursive: true });
const readyTimeoutMs = Number(args["ready-timeout-s"]) * 1000;

// Generated, throwaway secrets: kept out of <out>, which CI uploads.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sidekick-two-node-"));
const envFile = path.join(tmp, "smoke.env");
const configDir = path.join(tmp, "config");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...a) {
  console.error(`[two-node ${new Date().toISOString()}]`, ...a);
}

function run(cmd, argv, opts = {}) {
  return execFileSync(cmd, argv, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

function tryRun(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
  return { ok: r.status === 0, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const dcArgs = [
  "compose",
  "-p",
  project,
  "--env-file",
  envFile,
  ...composeFiles.flatMap((f) => ["-f", f]),
];
const dc = (...a) => run("docker", [...dcArgs, ...a]);
const tryDc = (...a) => tryRun("docker", [...dcArgs, ...a]);

// self-hosting/.env.example with generated secrets, as the benchmark does
// (scripts/bench/self-hosted/run.mjs).
function writeEnvFile() {
  const random = (bytes) =>
    run("openssl", ["rand", "-hex", String(bytes)]).trim();
  const lines = fs
    .readFileSync(path.join(root, "self-hosting/.env.example"), "utf8")
    .split("\n")
    .map((line) => {
      for (const [name, bytes] of [
        ["POSTGRES_PASSWORD", 32],
        ["STORAGE_ACCESS_KEY", 16],
        ["STORAGE_SECRET_KEY", 32],
      ]) {
        if (line.startsWith(`${name}=`)) return `${name}=${random(bytes)}`;
      }
      return line;
    });
  lines.push(`SERVER_IMAGE=${serverImage}`, `SMOKE_CONFIG_DIR=${configDir}`);
  fs.writeFileSync(envFile, lines.join("\n") + "\n", { mode: 0o600 });
}

// Sets each NAME=value in the env file, replacing the line that sets it.
function setEnv(values) {
  const lines = fs
    .readFileSync(envFile, "utf8")
    .split("\n")
    .filter((l) => !Object.keys(values).some((k) => l.startsWith(`${k}=`)));
  while (lines.at(-1) === "") lines.pop();
  for (const [k, v] of Object.entries(values)) lines.push(`${k}=${v}`);
  fs.writeFileSync(envFile, lines.join("\n") + "\n", { mode: 0o600 });
}

function imageId(image) {
  const r = tryRun("docker", [
    "image",
    "inspect",
    image,
    "--format",
    "{{.Id}}",
  ]);
  if (!r.ok) throw new Error(`image ${image} is not present locally`);
  return r.stdout.trim();
}

// Every server container with its host port and address on the compose
// network, ordered by name: <project>-server-1 is A, -server-2 is B.
function nodes() {
  const ids = dc("ps", "-a", "-q", "server").trim().split("\n").filter(Boolean);
  if (!ids.length) throw new Error("no server containers");
  const infos = JSON.parse(run("docker", ["inspect", ...ids]));
  infos.sort((x, y) => x.Name.localeCompare(y.Name, "en", { numeric: true }));
  return infos.map((info) => {
    const port = info.NetworkSettings.Ports?.["8888/tcp"]?.[0]?.HostPort;
    return {
      container: info.Name.replace(/^\//, ""),
      id: info.Id,
      image: info.Image,
      state: info.State.Status,
      ip: Object.values(info.NetworkSettings.Networks)[0]?.IPAddress ?? null,
      url: port ? `http://127.0.0.1:${port}` : null,
    };
  });
}

async function httpOk(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1000) });
    await res.text();
    return res.ok;
  } catch {
    return false;
  }
}

async function waitReady(node) {
  const t0 = Date.now();
  while (Date.now() - t0 < readyTimeoutMs) {
    if (node.url && (await httpOk(`${node.url}/`))) return Date.now() - t0;
    const state = run("docker", [
      "inspect",
      "--format",
      "{{.State.Status}}",
      node.id,
    ]).trim();
    if (state !== "running") {
      throw new Error(`node ${node.container} is ${state}, not running`);
    }
    await sleep(500);
  }
  throw new Error(
    `node ${node.container} did not answer GET / within ${readyTimeoutMs} ms`,
  );
}

function smoke([a, b]) {
  const r = tryRun(
    process.execPath,
    [path.join(here, "smoke.mjs"), "--a", a.url, "--b", b.url],
    { timeout: 180_000 },
  );
  const line = r.stdout.trim().split("\n").filter(Boolean).at(-1);
  try {
    return JSON.parse(line);
  } catch {
    return {
      ok: false,
      error: `smoke.mjs printed no result: ${r.stderr.trim().slice(-2000)} ${r.stdout.slice(-500)}`,
    };
  }
}

// Reads the backups bucket's lifecycle rules back with `rc` (in the
// createbuckets image, which has the credentials and bucket name), then puts a
// file tagged expire=true from inside the storage container, checks that a
// HEAD names the rule in x-amz-expiration, and deletes the file.
function backupsLifecycle() {
  const res = { ok: false };
  const exported = tryRun(
    "docker",
    [
      ...dcArgs,
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "/bin/sh",
      "createbuckets",
      "-c",
      'rc alias set local http://storage:9000 "$ACCESS_KEY" "$SECRET_KEY" >/dev/null && rc bucket lifecycle rule export "local/$S3_APP_BACKUPS_BUCKET" && echo "bucket=$S3_APP_BACKUPS_BUCKET"',
    ],
    { timeout: 120_000 },
  );
  if (!exported.ok) {
    res.error = `rc export failed: ${exported.stderr.trim()}`;
    return res;
  }
  const bucket = exported.stdout.match(/^bucket=(\S+)$/m)?.[1];
  let rules = [];
  try {
    rules = JSON.parse(exported.stdout.replace(/^bucket=.*$/m, "")).rules;
  } catch {
    res.error = `rc export printed no JSON: ${exported.stdout.trim()}`;
    return res;
  }
  res.rules = rules;
  const rule = rules?.find(
    (r) =>
      r.status === "Enabled" &&
      JSON.stringify(r.tags) === '{"expire":"true"}' &&
      r.expiration?.days === 32 &&
      !r.prefix,
  );
  if (!rule) {
    res.error = "no enabled rule with tag expire=true and 32 days";
    return res;
  }
  const probe = tryRun(
    "docker",
    [
      ...dcArgs,
      "exec",
      "-T",
      "-e",
      `BUCKET=${bucket}`,
      "storage",
      "sh",
      "-c",
      'set -e; u="http://127.0.0.1:9000/$BUCKET/lifecycle-probe/config.json"; a="aws:amz:us-east-1:s3"; k="$RUSTFS_ACCESS_KEY:$RUSTFS_SECRET_KEY"; curl -fsS -o /dev/null -X PUT --aws-sigv4 "$a" --user "$k" -H "x-amz-tagging: expire=true" --data-binary probe "$u"; curl -fsS -I --aws-sigv4 "$a" --user "$k" "$u"; curl -fsS -o /dev/null -X DELETE --aws-sigv4 "$a" --user "$k" "$u"',
    ],
    { timeout: 60_000 },
  );
  if (!probe.ok) {
    res.error = `probe file failed: ${probe.stderr.trim()}`;
    return res;
  }
  res.expiration = probe.stdout.match(/^x-amz-expiration: (.*?)\r?$/im)?.[1];
  const date = Date.parse(res.expiration?.match(/expiry-date="([^"]+)"/)?.[1]);
  const days = (date - Date.now()) / 86_400_000;
  // 32 days after the upload, rounded up to the next midnight UTC.
  res.ok =
    res.expiration?.includes(`rule-id="${rule.id}"`) && days > 31.99 && days <= 33;
  if (!res.ok) res.error = "HEAD shows no expiry 32 days out from that rule";
  return res;
}

// ---------------------------------------------------------------------------
// --upgrade-from

// The names a deployment from before the SQL rename has. The old project's
// name is spelled in two parts, as in scripts/brand/check-old-name.mjs: this
// test is about moving away from it.
const OLD = "ins" + "tant";
const OLD_NAMES = {
  POSTGRES_USER: OLD,
  POSTGRES_DB: OLD,
  S3_BUCKET: `${OLD}-bucket`,
  S3_APP_BACKUPS_BUCKET: `${OLD}-backups`,
};
const NEW_NAMES = {
  POSTGRES_USER: "sidekick",
  POSTGRES_DB: "sidekick",
  S3_BUCKET: "sidekick-bucket",
  S3_APP_BACKUPS_BUCKET: "sidekick-backups",
};

// psql in the postgres container, as the user and database the container
// was started with unless `as` names others. SQL on standard input.
function psql(sql, as = '-U "$POSTGRES_USER" -d "$POSTGRES_DB"') {
  const r = tryRun(
    "docker",
    [
      ...dcArgs,
      "exec",
      "-T",
      "postgres",
      "sh",
      "-c",
      `psql -X -q -v ON_ERROR_STOP=1 -tA ${as}`,
    ],
    { input: sql, timeout: 120_000 },
  );
  if (!r.ok) throw new Error(`psql: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

// Rows of every table named for the old project, or of the same tables
// under their new names.
function tableCounts(prefix) {
  const tables = psql(
    `select relname from pg_class where relkind = 'r' and relname like '${prefix}\\_%' order by 1;`,
  )
    .split("\n")
    .filter(Boolean);
  const counts = {};
  for (const t of tables)
    counts[t.slice(prefix.length + 1)] = Number(
      psql(`select count(*) from ${t};`),
    );
  return counts;
}

// `coreDist` is the dist directory of the core to write or read with; empty
// for the one built from this checkout.
function dataStep(mode, node, file, coreDist = "") {
  const r = tryRun(
    process.execPath,
    [
      path.join(here, "upgrade-data.mjs"),
      mode,
      "--url",
      node.url,
      "--file",
      file,
    ],
    {
      timeout: 120_000,
      env: { ...process.env, SIDEKICK_CORE_DIST: coreDist },
    },
  );
  try {
    return JSON.parse(r.stdout.trim().split("\n").at(-1));
  } catch {
    return { ok: false, error: r.stderr.trim().slice(-2000) };
  }
}

// An S3 request from inside the storage container, signed with its keys.
function storage(script, env) {
  return tryRun(
    "docker",
    [
      ...dcArgs,
      "exec",
      "-T",
      ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
      "storage",
      "sh",
      "-c",
      `set -e; a="aws:amz:us-east-1:s3"; k="$RUSTFS_ACCESS_KEY:$RUSTFS_SECRET_KEY"; ${script}`,
    ],
    { timeout: 60_000 },
  );
}

const PROBE = "upgrade-probe/probe.txt";

function putProbe(bucket) {
  const r = storage(
    'curl -fsS -o /dev/null -X PUT --aws-sigv4 "$a" --user "$k" -H "x-amz-tagging: expire=true" -H "content-type: text/plain" --data-binary "probe in $BUCKET" "http://127.0.0.1:9000/$BUCKET/$KEY"',
    { BUCKET: bucket, KEY: PROBE },
  );
  if (!r.ok) throw new Error(`put ${bucket}/${PROBE}: ${r.stderr.trim()}`);
}

// The probe file's body and tags in `bucket`.
function getProbe(bucket) {
  const r = storage(
    'curl -fsS --aws-sigv4 "$a" --user "$k" "http://127.0.0.1:9000/$BUCKET/$KEY"; echo; curl -fsS --aws-sigv4 "$a" --user "$k" "http://127.0.0.1:9000/$BUCKET/$KEY?tagging="',
    { BUCKET: bucket, KEY: PROBE },
  );
  if (!r.ok) return { ok: false, error: r.stderr.trim() };
  const [body, ...rest] = r.stdout.split("\n");
  const tags = rest.join("\n");
  return {
    body,
    tagged: /<Key>expire<\/Key>\s*<Value>true<\/Value>/.test(tags),
  };
}

// The users the migrations seed, by id, with the addresses migration 128
// gives them (on the reserved domain sidekick.invalid). The node runs as
// :dev, so its temporary apps belong to the first ephemeral-apps user.
const SEEDED_USERS = {
  "e1111111-1111-1111-1111-111111111ca7": "system-catalog-user@sidekick.invalid",
  "f487bef2-59f7-4176-9ad2-9f05c0c5db26": "testuser@sidekick.invalid",
  "dda67f26-6962-479e-b476-60e4b6963b74": "ephemeral-apps-dev@sidekick.invalid",
  "ee25bd4e-b968-4c1c-bde4-df046ef0dade": "ephemeral-apps@sidekick.invalid",
  "6f0f64c9-207f-4b35-aec7-82739dcde58e": "homepage-app@sidekick.invalid",
  "9bacaf3d-0c7d-46e6-bb1b-4b9fdb9c5b61": "getadb-apps@sidekick.invalid",
};
const TEMPORARY_APP_CREATOR = "dda67f26-6962-479e-b476-60e4b6963b74";

// id -> email of the seeded users, and the ids whose dashboard login is
// disabled.
function seededUsers() {
  const ids = Object.keys(SEEDED_USERS)
    .map((id) => `'${id}'`)
    .join(", ");
  const rows = psql(
    `select id || ' ' || email from sidekick_users where id in (${ids}) order by id;`,
  );
  const disabled = psql(
    `select user_id from user_flags where flag_name = 'dashboard-login-disabled' and user_id in (${ids}) order by user_id;`,
  );
  return {
    emails: Object.fromEntries(
      rows
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(" ")),
    ),
    login_disabled: disabled.split("\n").filter(Boolean),
  };
}

// A temporary app made on `node`: its creator in the database, and whether
// the node finds it as a temporary app again (GET /dash/apps/ephemeral/:id
// compares the creator with the user the sweeper also deletes by).
async function temporaryApp(node) {
  const res = await fetch(`${node.url}/dash/apps/ephemeral`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "upgrade-temporary-app" }),
  });
  if (!res.ok) return { ok: false, error: `${res.status} ${await res.text()}` };
  const { app } = await res.json();
  const again = await fetch(`${node.url}/dash/apps/ephemeral/${app.id}`);
  return {
    ok: true,
    creator: psql(`select creator_id from apps where id = '${app.id}';`),
    found_again: again.status,
  };
}

// The upgrade steps, as self-hosting/UPGRADE.md gives them in
// "Renaming the database, user and buckets". Keep the two the same.
function renameDatabase() {
  psql(
    `select 'create role sidekick_rename login superuser' where not exists (select from pg_roles where rolname = 'sidekick_rename') \\gexec\n`,
    '-U "$POSTGRES_USER" -d postgres',
  );
  const kept = psql(
    [
      `select 'alter database ${OLD} rename to sidekick' where exists (select from pg_database where datname = '${OLD}') \\gexec`,
      `select 'alter role ${OLD} rename to sidekick' where exists (select from pg_roles where rolname = '${OLD}') \\gexec`,
      "select case when rolpassword like 'SCRAM-SHA-256$%' then 'password kept' else 'set the password again' end from pg_authid where rolname = 'sidekick';",
      "",
    ].join("\n"),
    "-U sidekick_rename -d postgres",
  );
  if (kept !== "password kept") throw new Error(`renamed user: ${kept}`);
  psql("drop role sidekick_rename;\n", "-U sidekick -d sidekick");
  const left = psql(
    "select rolname from pg_roles where rolname = 'sidekick_rename';\n",
    "-U sidekick -d sidekick",
  );
  if (left) throw new Error("the temporary user sidekick_rename is still there");
}

function copyBuckets() {
  const r = tryRun(
    "docker",
    [
      ...dcArgs,
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "/bin/sh",
      "createbuckets",
      "-c",
      [
        "set -e",
        'rc alias set local http://storage:9000 "$ACCESS_KEY" "$SECRET_KEY"',
        "for b in bucket backups; do",
        `  rc bucket create --ignore-existing "local/sidekick-$b"`,
        `  rc object copy -r "local/${OLD}-$b/" "local/sidekick-$b/"`,
        `  rc diff -r "local/${OLD}-$b" "local/sidekick-$b"`,
        "done",
      ].join("\n"),
    ],
    { timeout: 300_000 },
  );
  if (!r.ok) throw new Error(`copying the buckets: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

async function upgradeFrom(oldImage) {
  const res = { from: oldImage, ok: false };
  const dataFile = path.join(tmp, "upgrade-data.json");
  log("pulling", oldImage);
  run("docker", ["pull", "--quiet", oldImage]);
  // A client newer than the released server may speak a wire format the old
  // server does not know: the data is written with the client of the commit
  // the image was built from.
  log(`building @sidekickdb/core at the commit of ${oldImage}`);
  const c0 = Date.now();
  const released = releasedClient(oldImage, path.join(tmp, "released-client"), {
    labels: (image) =>
      JSON.parse(
        run("docker", [
          "image",
          "inspect",
          "--format",
          "{{json .Config.Labels}}",
          image,
        ]),
      ),
    exec: (cmd, argv, cwd) =>
      run(cmd, argv, {
        cwd: cwd ?? root,
        env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1" },
      }),
    exists: fs.existsSync,
  });
  res.write_client = released.revision;
  res.read_client = "this checkout";
  log(
    `built the client of ${released.revision} in ${Math.round((Date.now() - c0) / 1000)} s`,
  );
  setEnv({ ...OLD_NAMES, SERVER_IMAGE: oldImage });
  log(`starting two server nodes from ${oldImage}`);
  dc("up", "-d", "--pull", "never", "server");
  let ns = nodes();
  await Promise.all(ns.map(waitReady));
  res.write = dataStep("write", ns[0], dataFile, released.dist);
  log(
    `data written before the upgrade with the client of ${released.revision}`,
    JSON.stringify(res.write),
  );
  if (!res.write.ok)
    throw new Error("writing the data before the upgrade failed");
  for (const b of [OLD_NAMES.S3_BUCKET, OLD_NAMES.S3_APP_BACKUPS_BUCKET])
    putProbe(b);
  // A release from after the rename already has the new table names.
  res.rows_before = tableCounts(OLD);
  if (!Object.keys(res.rows_before).length)
    res.rows_before = tableCounts("sidekick");
  const usersTable =
    psql(`select to_regclass('${OLD}_users') is not null;`) === "t"
      ? `${OLD}_users`
      : "sidekick_users";
  res.seeded_before = psql(
    `select count(*) from ${usersTable} where id in (${Object.keys(SEEDED_USERS)
      .map((id) => `'${id}'`)
      .join(", ")}) and email like '%@${OLD}db.com';`,
  );

  log("stopping the server, renaming the database, user and buckets");
  dc("stop", "server");
  renameDatabase();
  res.bucket_copy = copyBuckets();
  setEnv({ ...NEW_NAMES, SERVER_IMAGE: serverImage });

  log("starting two server nodes from the built image");
  dc("up", "-d", "--pull", "never", "server");
  ns = nodes();
  await Promise.all(ns.map(waitReady));

  res.migrations = psql("select version, dirty from schema_migrations;");
  res.left_with_old_name = psql(
    [
      `select relname from pg_class where relname like '${OLD}%'`,
      `union all select typname from pg_type where typname like '${OLD}%'`,
      `union all select conname from pg_constraint where conname like '%${OLD}%'`,
      `union all select proname from pg_proc where prosrc like '%${OLD}.%';`,
    ].join(" "),
  );
  res.database = psql("select current_user || ' ' || current_database();");
  res.rows_after = tableCounts("sidekick");
  res.read = dataStep("read", ns[1], dataFile);
  res.read_other_node = dataStep("read", ns[0], dataFile);
  log(
    "data read after the upgrade with the client of this checkout",
    JSON.stringify({ read: res.read, read_other_node: res.read_other_node }),
  );
  res.seeded_after = seededUsers();
  res.left_with_old_address = psql(
    `select count(*) from sidekick_users where email like '%${OLD}db.com';`,
  );
  res.temporary_app = await temporaryApp(ns[1]);
  res.probes = Object.fromEntries(
    [NEW_NAMES.S3_BUCKET, NEW_NAMES.S3_APP_BACKUPS_BUCKET].map((b) => [
      b,
      getProbe(b),
    ]),
  );
  const latest = Math.max(
    ...fs
      .readdirSync(path.join(root, "server/resources/migrations"))
      .map((f) => Number(f.match(/^(\d+)_/)?.[1] ?? 0)),
  );
  const problems = [];
  if (res.migrations !== `${latest}|f`)
    problems.push(`schema_migrations is ${res.migrations}, not ${latest}|f`);
  if (res.left_with_old_name)
    problems.push(`still named ${OLD}: ${res.left_with_old_name}`);
  if (res.database !== "sidekick sidekick")
    problems.push(`connected as ${res.database}`);
  if (
    !Object.keys(res.rows_before).length ||
    JSON.stringify(res.rows_after) !== JSON.stringify(res.rows_before)
  )
    problems.push("row counts differ");
  if (!res.read.ok) problems.push(`reading the data: ${res.read.error}`);
  if (res.seeded_before !== "6")
    problems.push(`seeded users with the old addresses before: ${res.seeded_before}, not 6`);
  const sorted = (o) => JSON.stringify(Object.entries(o).sort());
  if (sorted(res.seeded_after.emails) !== sorted(SEEDED_USERS))
    problems.push(`seeded users: ${JSON.stringify(res.seeded_after.emails)}`);
  if (res.seeded_after.login_disabled.length !== 6)
    problems.push(`dashboard login disabled for ${res.seeded_after.login_disabled.length} of the 6 seeded users`);
  if (res.left_with_old_address !== "0")
    problems.push(`${res.left_with_old_address} users still have an address at the old domain`);
  if (
    !res.temporary_app.ok ||
    res.temporary_app.creator !== TEMPORARY_APP_CREATOR ||
    res.temporary_app.found_again !== 200
  )
    problems.push(`temporary app: ${JSON.stringify(res.temporary_app)}`);
  if (!res.read_other_node.ok)
    problems.push(`reading the data on the other node: ${res.read_other_node.error}`);
  for (const [b, p] of Object.entries(res.probes)) {
    const want = `probe in ${b.replace("sidekick", OLD)}`;
    if (p.body !== want || !p.tagged)
      problems.push(`${b}/${PROBE}: ${JSON.stringify(p)}`);
  }
  res.problems = problems;
  res.ok = problems.length === 0;
  return res;
}

function printLogTails(ns) {
  for (const n of ns ?? []) {
    const r = tryRun("docker", ["logs", "--tail", "80", n.id]);
    console.error(`\n----- last lines of ${n.container} (${n.ip}) -----`);
    console.error((r.stdout + r.stderr).trim());
  }
}

const result = { steps: {} };
let ns = null;
let failed = false;

try {
  writeEnvFile();
  if (!args["skip-build"]) {
    log("building the server image");
    run(
      "docker",
      [
        "build",
        "-t",
        serverImage,
        "-f",
        "server/Dockerfile.self-hosted",
        "server",
      ],
      { stdio: ["ignore", "inherit", "inherit"] },
    );
  }
  const builtImage = imageId(serverImage);
  result.server_image = builtImage;

  log("generating one override.edn for both nodes");
  fs.mkdirSync(configDir);
  run("docker", [
    "run",
    "--rm",
    "-v",
    `${configDir}:/out`,
    serverImage,
    "/app/start.sh",
    "generate-override-config",
    "/out/override.edn",
  ]);
  // The container writes it as root; the nodes only read it.
  if (!fs.existsSync(path.join(configDir, "override.edn"))) {
    throw new Error("generate-override-config wrote no override.edn");
  }

  const check = tryDc("config", "--quiet");
  if (!check.ok) throw new Error(`compose config: ${check.stderr.trim()}`);

  log("pulling", registryServices.join(", "));
  dc("pull", "--quiet", ...registryServices);
  tryDc("down", "-v", "--remove-orphans");

  const t0 = Date.now();
  if (args["upgrade-from"]) {
    result.upgrade = await upgradeFrom(args["upgrade-from"]);
    log(
      `upgrade ${result.upgrade.ok ? "ok" : "FAILED"}`,
      JSON.stringify(result.upgrade),
    );
    if (!result.upgrade.ok) failed = true;
  } else {
    log("starting two server nodes");
    // --pull never: the local tag must not resolve to a registry image.
    dc("up", "-d", "--pull", "never", "server");
  }
  ns = nodes();
  result.nodes = ns;
  for (const n of ns) {
    if (n.image !== builtImage) {
      throw new Error(`${n.container} runs ${n.image}, not ${builtImage}`);
    }
  }
  if (
    ns.length !== 2 ||
    new Set(ns.map((n) => n.url)).size !== 2 ||
    ns.some((n) => !n.url)
  ) {
    throw new Error(`expected two nodes on two ports: ${JSON.stringify(ns)}`);
  }
  const ready = await Promise.all(ns.map(waitReady));
  result.steps.ready_ms = Math.max(...ready);
  log(
    "both nodes ready",
    ns.map((n) => `${n.container} ${n.ip} ${n.url}`).join(", "),
    `after ${Math.round((Date.now() - t0) / 1000)} s`,
  );

  // The shipped compose file starts Postgres with -c jit=off.
  const jit = tryRun(
    "docker",
    [
      ...dcArgs,
      "exec",
      "-T",
      "postgres",
      "sh",
      "-c",
      'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "show jit"',
    ],
    { timeout: 30_000 },
  );
  result.postgres_jit = jit.ok ? jit.stdout.trim() : null;
  log(`postgres: show jit -> ${result.postgres_jit ?? jit.stderr.trim()}`);
  if (result.postgres_jit !== "off") failed = true;

  // createbuckets set the lifecycle rule for app backups, and the store
  // applies it to a file tagged the way the server tags backup files.
  result.backups_lifecycle = backupsLifecycle();
  log("backups lifecycle", JSON.stringify(result.backups_lifecycle));
  if (!result.backups_lifecycle.ok) failed = true;

  log("smoke");
  result.smoke = smoke(ns);
  log(
    `smoke ${result.smoke.ok ? "ok" : "FAILED"}`,
    JSON.stringify(result.smoke),
  );
  if (!result.smoke.ok) failed = true;

  if (args.restart) {
    // Data written before the restart, read after it from the restarted
    // node and from the other one, each by a new session.
    const restartFile = path.join(tmp, "restart-data.json");
    result.restart_write = dataStep("write", ns[0], restartFile);
    if (!result.restart_write.ok) failed = true;
    log(`restarting node A (${ns[0].container})`);
    const r0 = Date.now();
    run("docker", ["restart", ns[0].id]);
    ns = nodes();
    result.nodes_after_restart = ns;
    result.steps.restart_ready_ms = await waitReady(ns[0]);
    log(`node A back after ${Math.round((Date.now() - r0) / 1000)} s`);
    if (result.restart_write.ok) {
      result.restart_read = ns.map((n) => dataStep("read", n, restartFile));
      log("data written before the restart", JSON.stringify(result.restart_read));
      if (result.restart_read.some((r) => !r.ok)) failed = true;
    }
    result.smoke_after_restart = smoke(ns);
    log(
      `smoke after restart ${result.smoke_after_restart.ok ? "ok" : "FAILED"}`,
      JSON.stringify(result.smoke_after_restart),
    );
    if (!result.smoke_after_restart.ok) failed = true;
  }
} catch (e) {
  failed = true;
  result.error = String(e.message ?? e);
  log("failed:", result.error);
}

result.ok = !failed;
fs.writeFileSync(
  path.join(out, "result.json"),
  JSON.stringify(result, null, 2),
);
const logs = tryDc("logs", "--timestamps", "--no-color");
fs.writeFileSync(path.join(out, "logs.txt"), logs.stdout + logs.stderr);
if (failed) {
  try {
    ns = nodes();
  } catch {}
  printLogTails(ns);
}
tryDc("down", "-v", "--remove-orphans");
fs.rmSync(tmp, { recursive: true, force: true });
log(`wrote ${out}/result.json and ${out}/logs.txt`);
process.exit(failed ? 1 : 0);
