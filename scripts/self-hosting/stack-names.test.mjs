// Runs, with a stand-in for the storage client `rc`, the createbuckets script
// of each compose file and swarm.yml: it creates the configured buckets and
// sends rc nothing about the default buckets from before the rename.
// Run with: node --test scripts/self-hosting/stack-names.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

// The old project's name, spelled in two parts so that the rename leaves it
// alone.
const OLD = 'ins' + 'tant';

// The script createbuckets runs: its folded `entrypoint: >` block, joined,
// with the file's `$` escaping undone (swarm.yml is interpolated twice).
function createbucketsScript(file) {
  const lines = fs
    .readFileSync(path.join(root, 'self-hosting', file), 'utf8')
    .split('\n');
  const start = lines.indexOf('  createbuckets:');
  assert.ok(start >= 0, `${file}: no createbuckets service`);
  const from = lines.indexOf('    entrypoint: >', start);
  assert.ok(from > start, `${file}: no folded entrypoint`);
  const to = lines.findIndex((l, i) => i > from && /exit"$/.test(l));
  const text = lines
    .slice(from + 1, to + 1)
    .map((l) => l.trim())
    .join(' ');
  const m = text.match(/^\/bin\/sh -c "([\s\S]*)"$/);
  assert.ok(m, `${file}: entrypoint is not /bin/sh -c "..."`);
  const dollars = file === 'swarm.yml' ? /\$\$\$\$/g : /\$\$/g;
  return m[1].replace(dollars, '$').replaceAll('\\"', '"');
}

// rc that logs every call and succeeds; `bucket create` is also logged on
// its own.
function fakeRc(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'rc'),
    `#!/bin/sh
echo "$*" >> "${dir}/calls"
[ "$1 $2" = "bucket create" ] && echo "$4" >> "${dir}/created"
exit 0
`,
    { mode: 0o755 },
  );
  return bin;
}

function run(file, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'createbuckets-'));
  try {
    const bin = fakeRc(dir);
    const r = spawnSync('/bin/sh', ['-c', createbucketsScript(file)], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        ACCESS_KEY: 'a',
        SECRET_KEY: 'b',
        S3_BUCKET: 'sidekick-bucket',
        S3_APP_BACKUPS_BUCKET: 'sidekick-backups',
        ...env,
      },
    });
    const lines = (f) =>
      fs.existsSync(path.join(dir, f))
        ? fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')
        : [];
    return {
      status: r.status,
      stderr: r.stderr,
      created: lines('created'),
      calls: lines('calls'),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const FILES = [
  'docker-compose.yml',
  'docker-compose.with-caddy.yml',
  'docker-compose.local.yml',
  'swarm.yml',
];

test('createbuckets creates the configured buckets', () => {
  for (const file of FILES) {
    for (const env of [
      // The defaults.
      {},
      // Other names set in .env, here the old defaults.
      { S3_BUCKET: `${OLD}-bucket`, S3_APP_BACKUPS_BUCKET: `${OLD}-backups` },
    ]) {
      const r = run(file, env);
      assert.equal(r.status, 0, `${file}: ${r.stderr}`);
      assert.deepEqual(r.created, [
        `local/${env.S3_BUCKET ?? 'sidekick-bucket'}`,
        `local/${env.S3_APP_BACKUPS_BUCKET ?? 'sidekick-backups'}`,
      ]);
      // Only the configured buckets are named: nothing looks for the old
      // default ones.
      if (!env.S3_BUCKET)
        assert.deepEqual(
          r.calls.filter((c) => c.includes(`${OLD}-`)),
          [],
          file,
        );
    }
  }
});
