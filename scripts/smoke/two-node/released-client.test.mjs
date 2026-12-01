// Which client writes the data before the upgrade (released-client.mjs), and
// the failure when the released image does not say which commit it is.
// Run with: node --test scripts/smoke/two-node/*.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  OUTPUT_CHARS,
  OUTPUT_LINES,
  REPOSITORY,
  REVISION_LABEL,
  buildSteps,
  releasedClient,
  releasedRevision,
} from "./released-client.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SHA = "db2e5884e1c0d54753f907830cdc548eabe33d80";
const IMAGE = "ghcr.io/sidekickdb/server:latest";

function fake({
  labels = { [REVISION_LABEL]: SHA },
  fail,
  error = { stderr: "no such commit\n" },
  exists = true,
} = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      labels: (image) => {
        calls.push(["labels", image]);
        return labels;
      },
      exec: (cmd, argv, cwd) => {
        calls.push([cmd, argv, cwd]);
        if (fail && `${cmd} ${argv.join(" ")}`.includes(fail))
          throw Object.assign(new Error("exit 1"), error);
      },
      exists: () => exists,
    },
  };
}

test("builds the core of the image's revision and returns its dist", () => {
  const f = fake();
  const got = releasedClient(IMAGE, "/scratch/rc", f.deps);
  assert.deepEqual(got, {
    revision: SHA,
    dist: "/scratch/rc/client/packages/core/dist",
  });
  assert.deepEqual(f.calls[0], ["labels", IMAGE]);
  assert.deepEqual(f.calls.slice(1), buildSteps(SHA, "/scratch/rc"));
});

test("fetches only that commit, only from this repository", () => {
  const steps = buildSteps(SHA, "/scratch/rc");
  assert.equal(REPOSITORY, "https://github.com/SidekickDB/sidekick.git");
  const remotes = steps.filter(([c, a]) => c === "git" && a[0] === "remote");
  assert.deepEqual(remotes, [
    ["git", ["remote", "add", "origin", REPOSITORY], "/scratch/rc"],
  ]);
  const fetches = steps.filter(([c, a]) => c === "git" && a[0] === "fetch");
  assert.equal(fetches.length, 1);
  assert.deepEqual(fetches[0][1].slice(-2), ["origin", SHA]);
  const urls = steps.flatMap(([, a]) => a).filter((x) => /:\/\/|^git@/.test(x));
  assert.deepEqual(urls, [REPOSITORY]);
  const pnpm = steps.filter(([c]) => c === "pnpm");
  assert.ok(pnpm.length === 2);
  for (const [, , cwd] of pnpm) assert.equal(cwd, "/scratch/rc/client");
});

test("an image without the revision label fails, naming the label and the way out", () => {
  for (const labels of [null, {}, { "org.opencontainers.image.source": "x" }]) {
    const f = fake({ labels });
    assert.throws(
      () => releasedClient("sidekickdb-server:sk-smoke-rc", "/scratch/rc", f.deps),
      (e) =>
        e.message.startsWith(
          `sidekickdb-server:sk-smoke-rc has no ${REVISION_LABEL} label`,
        ) && e.message.includes("--upgrade-from none"),
    );
    // Nothing is built, and nothing falls back to the branch's client.
    assert.deepEqual(f.calls, [["labels", "sidekickdb-server:sk-smoke-rc"]]);
  }
});

test("a revision that is not a full commit SHA fails", () => {
  for (const rev of ["v2.0.2", SHA.slice(0, 12), `${SHA} `, "main"])
    assert.throws(
      () => releasedRevision(IMAGE, { [REVISION_LABEL]: rev }),
      /not a full commit SHA/,
    );
});

test("a failing build step fails with the commit, the step and its output", () => {
  const f = fake({ fail: "fetch" });
  assert.throws(
    () => releasedClient(IMAGE, "/scratch/rc", f.deps),
    (e) =>
      e.message ===
      `building @sidekickdb/core at ${SHA} (the commit of ${IMAGE}) failed at \`git fetch -q --depth 1 --filter=blob:none origin ${SHA}\`\nstderr:\nno such commit`,
  );
  assert.ok(!f.calls.some(([c]) => c === "pnpm"));
});

test("a failing step's stdout is in the message: pnpm prints its errors there", () => {
  const f = fake({
    fail: "pnpm i",
    error: {
      stdout: " ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with \"frozen-lockfile\"\n",
      stderr: "",
    },
  });
  assert.throws(
    () => releasedClient(IMAGE, "/scratch/rc", f.deps),
    (e) =>
      e.message.endsWith(
        `failed at \`pnpm i --frozen-lockfile --prefer-offline --filter @sidekickdb/core...\`\nstdout:\n ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile"`,
      ),
  );
});

test("both streams are labelled and cut to their tails", () => {
  const lines = Array.from({ length: 500 }, (_, i) => `line ${i}`).join("\n");
  const f = fake({
    fail: "turbo",
    error: { stdout: `${lines}\nERR_PNPM_RECURSIVE_RUN_FIRST_FAIL`, stderr: "x".repeat(10000) },
  });
  assert.throws(
    () => releasedClient(IMAGE, "/scratch/rc", f.deps),
    (e) => {
      const [, out] = e.message.split("\nstdout");
      const [stdout, stderr] = out.split("\nstderr");
      assert.match(stdout, new RegExp(`^ \\(last ${OUTPUT_LINES} of 501 lines\\):\n`));
      assert.ok(stdout.endsWith("\nERR_PNPM_RECURSIVE_RUN_FIRST_FAIL"));
      assert.ok(!stdout.includes("line 0\n"));
      assert.equal(stdout.split("\n").length, OUTPUT_LINES + 1);
      assert.match(stderr, new RegExp(`^ \\(last ${OUTPUT_CHARS} characters\\):\nx+$`));
      assert.equal(stderr.split("\n")[1].length, OUTPUT_CHARS);
      return true;
    },
  );
});

test("a step that printed nothing fails with the error's message", () => {
  const f = fake({ fail: "--detach", error: { stdout: "", stderr: "  \n" } });
  assert.throws(
    () => releasedClient(IMAGE, "/scratch/rc", f.deps),
    (e) => e.message.endsWith("FETCH_HEAD`\nerror:\nexit 1"),
  );
});

test("a build that leaves no core fails", () => {
  const f = fake({ exists: false });
  assert.throws(
    () => releasedClient(IMAGE, "/scratch/rc", f.deps),
    /left no \/scratch\/rc\/client\/packages\/core\/dist\/esm\/index\.js/,
  );
});

// client.mjs loads the core in SIDEKICK_CORE_DIST when it is set and not
// empty (here a stand-in), else the checkout's core.
const clientMjs = path.join(here, "../../bench/self-hosted/client.mjs");
const checkoutCore = path.resolve(
  here,
  "../../../client/packages/core/dist/esm/index.js",
);

function loadClient(dist) {
  const r = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const m = await import(${JSON.stringify(pathToFileURL(clientMjs).href)}); console.log(JSON.stringify({ entry: m.coreEntry.href, marker: m.core.marker ?? null }));`,
    ],
    { env: { ...process.env, SIDEKICK_CORE_DIST: dist }, encoding: "utf8" },
  );
  return r.status === 0 ? JSON.parse(r.stdout) : { error: r.stderr };
}

test("client.mjs loads the core SIDEKICK_CORE_DIST names", () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "released-core-"));
  try {
    fs.mkdirSync(path.join(dist, "esm"));
    fs.writeFileSync(
      path.join(dist, "esm/index.js"),
      'export const marker = "released"; export const init = () => {}; export class StorageInterface {}\n',
    );
    assert.deepEqual(loadClient(dist), {
      entry: pathToFileURL(path.join(dist, "esm/index.js")).href,
      marker: "released",
    });
  } finally {
    fs.rmSync(dist, { recursive: true, force: true });
  }
});

test("client.mjs loads the checkout's core when SIDEKICK_CORE_DIST is empty", () => {
  const got = loadClient("");
  // The checkout's core may not be built where the tests run.
  if (got.error) assert.match(got.error, /client\/packages\/core\/dist\/esm\/index\.js/);
  else assert.deepEqual(got, { entry: pathToFileURL(checkoutCore).href, marker: null });
});
