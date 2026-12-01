// The benchmark's pull request path filter lists the client packages the
// dashboard image is built from: client/Dockerfile.www runs
// `turbo prune sidekick-www`, which keeps client/www and every workspace
// package it depends on, directly or through another package (dependencies
// of every kind, devDependencies included: `turbo build` builds them all).
// This test derives that set from the package.json files and fails when the
// workflow lists another one, so a package the dashboard starts to bundle
// cannot be left out of the filter.
// Run: node --test scripts/bench/self-hosted/paths.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const client = path.join(root, 'client');
const workflow = path.join(
  root,
  '.github/workflows/sidekick-self-hosted-bench.yml',
);

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const DEP_KINDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

// Workspace packages by name: client/pnpm-workspace.yaml lists
// packages/*, sandbox/* and www.
function workspacePackages() {
  const dirs = ['www'];
  for (const parent of ['packages', 'sandbox']) {
    for (const d of fs.readdirSync(path.join(client, parent))) {
      dirs.push(`${parent}/${d}`);
    }
  }
  const byName = new Map();
  for (const dir of dirs) {
    const file = path.join(client, dir, 'package.json');
    if (fs.existsSync(file)) byName.set(readJson(file).name, { dir, ...readJson(file) });
  }
  return byName;
}

function dashboardClosure() {
  const byName = workspacePackages();
  const www = [...byName.values()].find((p) => p.dir === 'www');
  const seen = new Set([www.dir]);
  const queue = [www];
  while (queue.length) {
    const pkg = queue.shift();
    for (const kind of DEP_KINDS) {
      for (const name of Object.keys(pkg[kind] ?? {})) {
        const dep = byName.get(name);
        if (dep && !seen.has(dep.dir)) {
          seen.add(dep.dir);
          queue.push(dep);
        }
      }
    }
  }
  return [...seen].sort();
}

// The `paths:` entries under `pull_request:`.
function pullRequestPaths() {
  const lines = fs.readFileSync(workflow, 'utf8').split('\n');
  const start = lines.findIndex((l) => /^ {2}pull_request:\s*$/.test(l));
  assert.ok(start >= 0, 'no pull_request trigger');
  assert.match(lines[start + 1], /^ {4}paths:\s*$/);
  const paths = [];
  for (const l of lines.slice(start + 2)) {
    const m = l.match(/^ {6}- '([^']+)'\s*$/);
    if (!m) break;
    paths.push(m[1]);
  }
  return paths;
}

test('the workspace graph reaches the packages the dashboard is known to bundle', () => {
  const closure = dashboardClosure();
  for (const dir of ['www', 'packages/core', 'packages/react', 'packages/version']) {
    assert.ok(closure.includes(dir), dir);
  }
});

test('the pull request filter lists exactly the packages of the dashboard image', () => {
  const listed = pullRequestPaths()
    .filter((p) => /^client\/(www|packages|sandbox)\b/.test(p))
    .sort();
  const expected = dashboardClosure().map((dir) => `client/${dir}/**`).sort();
  assert.deepEqual(listed, expected);
});
