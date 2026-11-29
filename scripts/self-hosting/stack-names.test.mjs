// Runs, with a stand-in for the storage client `rc`, the createbuckets script
// of each compose file and swarm.yml: it stops before creating anything when
// a bucket with the old default name exists and the configured one does not,
// and creates the buckets otherwise. Also runs UPGRADE.md's check for the
// database, user and bucket names that .env does not set ("Upgrading an
// existing deployment"), exactly as written.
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

test('createbuckets stops when only the old default bucket exists', () => {
  for (const file of FILES) {
    for (const existing of [
      `${OLD}-bucket ${OLD}-backups`,
      `sidekick-bucket ${OLD}-backups`,
      `${OLD}-bucket sidekick-backups`,
    ]) {
      const r = run(file, { EXISTING: existing });
      assert.equal(r.status, 1, `${file}, ${existing}`);
      assert.match(r.stderr, /Renaming the database, user and buckets/);
      // By URL: an operator may have only the compose file.
      assert.ok(
        r.stderr.includes(
          'https://github.com/SidekickDB/sidekick/blob/main/self-hosting/UPGRADE.md#renaming-the-database-user-and-buckets,',
        ),
        file,
      );
      assert.deepEqual(r.created, [], `${file}: created ${r.created}`);
    }
  }
});

test('createbuckets creates the buckets otherwise', () => {
  for (const file of FILES) {
    for (const [existing, env] of [
      // A new deployment.
      ['', {}],
      // Upgraded: the buckets were copied, the old ones are still there.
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

// The first ```sh block after the bullet that introduces the check, with the
// list indentation removed.
function readmeCheck() {
  const readme = fs.readFileSync(
    path.join(root, 'self-hosting/UPGRADE.md'),
    'utf8',
  );
  const start = readme.indexOf('The defaults of the database, its user and');
  assert.ok(start > 0, 'no bullet about the database and bucket names');
  const m = readme.slice(start).match(/\n( *)```sh\n([\s\S]*?)\n\1```/);
  assert.ok(m, 'no ```sh block after the bullet');
  return m[2]
    .split('\n')
    .map((line) => line.slice(m[1].length))
    .join('\n');
}

test('the UPGRADE.md check prints the names .env does not set', () => {
  const cmd = readmeCheck();
  for (const [env, want] of [
    ['', 'POSTGRES_USER POSTGRES_DB S3_BUCKET S3_APP_BACKUPS_BUCKET'],
    [
      `POSTGRES_USER=${OLD}\nPOSTGRES_DB=${OLD}\nS3_BUCKET=${OLD}-bucket\nS3_APP_BACKUPS_BUCKET=\n`,
      'S3_APP_BACKUPS_BUCKET',
    ],
    [
      `POSTGRES_USER=sidekick\nPOSTGRES_DB=sidekick\nS3_BUCKET=sidekick-bucket\nS3_APP_BACKUPS_BUCKET=sidekick-backups\n`,
      '',
    ],
    ['# POSTGRES_USER=x\nS3_BUCKET=b\n', 'POSTGRES_USER POSTGRES_DB S3_APP_BACKUPS_BUCKET'],
    // Empty, also quoted or blank, counts as not set, as in Compose.
    [
      `POSTGRES_USER="${OLD}"\nPOSTGRES_DB='${OLD}'\nS3_BUCKET=""\nS3_APP_BACKUPS_BUCKET= \n`,
      'S3_BUCKET S3_APP_BACKUPS_BUCKET',
    ],
  ]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-names-'));
    try {
      fs.writeFileSync(path.join(dir, '.env'), env);
      for (const sh of ['sh', 'bash']) {
        const r = spawnSync(sh, ['-c', cmd], { cwd: dir, encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
        assert.equal(r.stdout.trim().split(/\s+/).filter(Boolean).join(' '), want);
      }
      assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8'), env);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
