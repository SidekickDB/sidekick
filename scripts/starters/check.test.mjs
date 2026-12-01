import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseStarters,
  plannedChecks,
  pointAtTarballs,
  registryLeaks,
} from "./check.mjs";

const tarballs = new Map([
  ["@sidekickdb/core", "/t/sidekickdb-core-2.0.1.tgz"],
  ["@sidekickdb/react", "/t/sidekickdb-react-2.0.1.tgz"],
  ["create-sidekick-app", "/t/create-sidekick-app-2.0.1.tgz"],
]);

test("parseStarters reads the --base choices, also when the help wraps", () => {
  const help = `Options:
  -b --base <template>  The base template to scaffold from (choices:
                        "next-js-app-dir", "vite-react",
                        "bun-react")
  -g --git              Create a git repo in the new project (default: true)
  -a --app <app-id>     Link to an existing app (choices: "nope")`;
  assert.deepEqual(parseStarters(help), ["next-js-app-dir", "vite-react", "bun-react"]);
  assert.throws(() => parseStarters("Options:\n  -g --git"), /no `--base` choices/);
});

test("pointAtTarballs rewrites @sidekickdb dependencies and overrides them all", () => {
  const pkg = {
    dependencies: { "@sidekickdb/react": "latest", react: "^19" },
    devDependencies: { "@sidekickdb/core": "latest" },
    overrides: { foo: "1.0.0" },
  };
  const out = pointAtTarballs(pkg, tarballs);
  assert.deepEqual(out.dependencies, {
    "@sidekickdb/react": "file:/t/sidekickdb-react-2.0.1.tgz",
    react: "^19",
  });
  assert.deepEqual(out.devDependencies, { "@sidekickdb/core": "file:/t/sidekickdb-core-2.0.1.tgz" });
  assert.deepEqual(out.overrides, {
    foo: "1.0.0",
    "@sidekickdb/core": "file:/t/sidekickdb-core-2.0.1.tgz",
    "@sidekickdb/react": "file:/t/sidekickdb-react-2.0.1.tgz",
  });
  assert.equal(pkg.dependencies["@sidekickdb/react"], "latest", "input unchanged");
});

test("plannedChecks follows the project's scripts and files", () => {
  const names = (pkg, files, pm = "npm") =>
    plannedChecks(pkg, files, pm).map((c) => [c.name, c.cmd, ...c.args].join(" "));
  // Next.js style: typecheck script, lint, Prettier config.
  assert.deepEqual(
    names(
      { scripts: { build: "next build", typecheck: "tsc --noEmit", lint: "eslint ." } },
      ["tsconfig.json", ".prettierrc.json"],
    ),
    [
      "build npm run build",
      "typecheck npm run typecheck",
      "lint npm run lint",
      "prettier node_modules/.bin/prettier --check .",
    ],
  );
  // Vue: type-check script.
  assert.deepEqual(names({ scripts: { build: "x", "type-check": "vue-tsc" } }, ["tsconfig.json"]), [
    "build npm run build",
    "typecheck npm run type-check",
  ]);
  // Expo-like: no build, tsc where there is a tsconfig.json.
  assert.deepEqual(names({ scripts: { lint: "expo lint" } }, ["tsconfig.json"]), [
    "typecheck node_modules/.bin/tsc --noEmit",
    "lint npm run lint",
  ]);
  // A root tsconfig.json with only references: build mode, which checks them.
  const solution = '{\n  // c\n  "files": [],\n  "references": [{ "path": "./tsconfig.app.json" }]\n}';
  assert.deepEqual(
    plannedChecks({ scripts: { build: "x" } }, ["tsconfig.json"], "npm", solution).map(
      (c) => [c.name, c.cmd, ...c.args].join(" "),
    ),
    ["build npm run build", "typecheck node_modules/.bin/tsc -b --noEmit"],
  );
  // The starter's own script wins over references.
  assert.deepEqual(
    plannedChecks({ scripts: { "type-check": "vue-tsc --build" } }, ["tsconfig.json"], "npm", solution).map(
      (c) => [c.name, c.cmd, ...c.args].join(" "),
    ),
    ["typecheck npm run type-check"],
  );
  // Bun, Prettier as a dependency, no tsconfig.json.
  assert.deepEqual(names({ scripts: { build: "x" }, devDependencies: { prettier: "3" } }, [], "bun"), [
    "build bun run build",
    "prettier node_modules/.bin/prettier --check .",
  ]);
});

function withProject(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sk-starters-test-"));
  try {
    for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), c);
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("registryLeaks accepts tarballs and names registry packages (npm)", () => {
  const lock = (resolved) =>
    JSON.stringify({
      packages: {
        "": {},
        "node_modules/@sidekickdb/react": { resolved: "file:/t/sidekickdb-react-2.0.1.tgz" },
        "node_modules/x/node_modules/@sidekickdb/core": { resolved },
        "node_modules/react": { resolved: "https://registry.npmjs.org/react/-/react-19.0.0.tgz" },
      },
    });
  withProject({ "package-lock.json": lock("file:/t/sidekickdb-core-2.0.1.tgz") }, (dir) =>
    assert.deepEqual(registryLeaks(dir, tarballs), []),
  );
  withProject(
    {
      "package-lock.json": lock(
        "https://registry.npmjs.org/@sidekickdb/core/-/core-2.0.1.tgz",
      ),
    },
    (dir) =>
      assert.deepEqual(registryLeaks(dir, tarballs), [
        "node_modules/x/node_modules/@sidekickdb/core resolved from https://registry.npmjs.org/@sidekickdb/core/-/core-2.0.1.tgz",
      ]),
  );
});

test("registryLeaks reads bun.lock", () => {
  const lock = (spec) => `{
  "packages": {
    "@sidekickdb/react": ["@sidekickdb/react@/t/sidekickdb-react-2.0.1.tgz", {}],
    "@sidekickdb/core": ["${spec}", "", {}, "sha512-x"],
  }
}`;
  withProject({ "bun.lock": lock("@sidekickdb/core@/t/sidekickdb-core-2.0.1.tgz") }, (dir) =>
    assert.deepEqual(registryLeaks(dir, tarballs), []),
  );
  withProject({ "bun.lock": lock("@sidekickdb/core@2.0.1") }, (dir) =>
    assert.deepEqual(registryLeaks(dir, tarballs), ["@sidekickdb/core resolved as @sidekickdb/core@2.0.1"]),
  );
  withProject({}, (dir) => assert.equal(registryLeaks(dir, tarballs).length, 1));
});
