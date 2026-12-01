// Runs, with a stand-in for the storage client `rc`, the createbuckets script
// of each compose file and swarm.yml: it creates the configured buckets, and
// buckets under the names from before the rename change nothing.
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

// rc as the script uses it: `object list local/<bucket>` succeeds only for
// a bucket in $EXISTING; `bucket create` is logged; the rest succeeds.
function fakeRc(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'rc'),
    `#!/bin/sh
case "$1 $2" in
  "object list") for b in $EXISTING; do [ "local/$b" = "$3" ] && exit 0; done; exit 1 ;;
  "bucket create") echo "$4" >> "${dir}/created" ;;
esac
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
    const created = fs.existsSync(path.join(dir, 'created'))
      ? fs.readFileSync(path.join(dir, 'created'), 'utf8').trim().split('\n')
      : [];
    return { status: r.status, stderr: r.stderr, created };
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
    for (const [existing, env] of [
      // A new deployment.
      ['', {}],
      // Buckets under the old names exist and are left alone.
      [`${OLD}-bucket ${OLD}-backups`, {}],
      [`${OLD}-bucket ${OLD}-backups sidekick-bucket sidekick-backups`, {}],
      // The old names kept in .env.
      [
        `${OLD}-bucket ${OLD}-backups`,
        { S3_BUCKET: `${OLD}-bucket`, S3_APP_BACKUPS_BUCKET: `${OLD}-backups` },
      ],
    ]) {
      const r = run(file, { EXISTING: existing, ...env });
      assert.equal(r.status, 0, `${file}, ${existing}: ${r.stderr}`);
      assert.deepEqual(r.created, [
        `local/${env.S3_BUCKET ?? 'sidekick-bucket'}`,
        `local/${env.S3_APP_BACKUPS_BUCKET ?? 'sidekick-backups'}`,
      ]);
    }
  }
});
