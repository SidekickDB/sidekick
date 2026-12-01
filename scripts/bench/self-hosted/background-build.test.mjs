// background-build.sh with a stand-in `docker` on PATH: a build that fails
// or is killed is reported at once, with its log.
// Run: node --test scripts/bench/self-hosted/background-build.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./background-build.sh', import.meta.url));

// A stand-in docker that prints BuildKit's context lines, then runs `rest`.
function setup(rest) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-build-'));
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'docker'),
    `#!/usr/bin/env bash
echo $$ > "${tmp}/docker.pid"
echo '#7 [internal] load build context'
echo '#7 DONE 0.4s'
${rest}
`,
    { mode: 0o755 },
  );
  const dir = path.join(tmp, 'build');
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    BG_WAIT_SECONDS: '20',
    BG_CONTEXT_SECONDS: '5',
  };
  const run = (...argv) => {
    const t0 = Date.now();
    const r = spawnSync('bash', [script, ...argv], {
      env,
      encoding: 'utf8',
      timeout: 30_000,
    });
    return { ...r, seconds: (Date.now() - t0) / 1000 };
  };
  const start = () => run('start', dir, 'img:local', 'Dockerfile', '.');
  const wait = () => run('wait', dir);
  // The build's background process (start writes it) or the stand-in docker.
  const pid = (which) =>
    Number(
      fs.readFileSync(
        which === 'build' ? path.join(dir, 'pid') : path.join(tmp, 'docker.pid'),
        'utf8',
      ),
    );
  tmps.push(tmp);
  return { tmp, start, wait, pid };
}

const tmps = [];
test.after(() => {
  for (const t of tmps) fs.rmSync(t, { recursive: true, force: true });
});

test('a build that succeeds: wait returns 0 and prints the log', () => {
  const b = setup('echo built ok; exit 0');
  assert.equal(b.start().status, 0);
  const r = b.wait();
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /built ok/);
  assert.match(r.stdout, /Build ended with status 0/);
});

test('a build that fails: wait returns its status at once and prints the log', () => {
  const b = setup('sleep 1; echo "ERROR: turbo build failed"; exit 3');
  assert.equal(b.start().status, 0);
  const r = b.wait();
  assert.equal(r.status, 3);
  assert.ok(r.seconds < 10, `${r.seconds} s`);
  assert.match(r.stdout, /ERROR: turbo build failed/);
  assert.match(r.stdout, /Build ended with status 3/);
});

test('a killed docker: wait reports its status (137) with the log', () => {
  const b = setup('echo building; sleep 30');
  assert.equal(b.start().status, 0);
  process.kill(b.pid('docker'), 'SIGKILL');
  const r = b.wait();
  assert.equal(r.status, 137);
  assert.ok(r.seconds < 10, `${r.seconds} s`);
  assert.match(r.stdout, /building/);
});

test('a killed build process: wait fails at once with the log', () => {
  const b = setup('echo building; sleep 30');
  assert.equal(b.start().status, 0);
  const docker = b.pid('docker');
  process.kill(b.pid('build'), 'SIGKILL');
  try {
    const r = b.wait();
    assert.equal(r.status, 1);
    assert.ok(r.seconds < 10, `${r.seconds} s`);
    assert.match(r.stdout, /building/);
    assert.match(r.stdout, /gone without a status/);
  } finally {
    process.kill(docker, 'SIGKILL');
  }
});

test('a build that ends before reading its context fails the start with the log', () => {
  const b = setup('');
  fs.writeFileSync(
    path.join(b.tmp, 'bin', 'docker'),
    '#!/usr/bin/env bash\necho "ERROR: no such Dockerfile"; exit 1\n',
  );
  const r = b.start();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no such Dockerfile/);
  assert.match(r.stdout, /ended before it read its context/);
});

test('a build that never reads its context fails the start after the bound', () => {
  const b = setup('');
  fs.writeFileSync(
    path.join(b.tmp, 'bin', 'docker'),
    `#!/usr/bin/env bash\necho $$ > "${b.tmp}/docker.pid"\necho resolving; sleep 30\n`,
  );
  try {
    const r = b.start();
    assert.equal(r.status, 1);
    assert.ok(r.seconds < 15, `${r.seconds} s`);
    assert.match(r.stdout, /did not read its context within 5 s/);
  } finally {
    process.kill(b.pid('docker'), 'SIGKILL');
  }
});
