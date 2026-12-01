// background-build.sh with a stand-in `docker` on PATH. Each case fixes the
// order of events itself: the stand-in prints, exits or blocks on a FIFO
// the test controls, so no outcome depends on when the script polls.
// Run: node --test scripts/bench/self-hosted/background-build.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./background-build.sh', import.meta.url));
const CONTEXT = "echo '#7 [internal] load build context'; echo '#7 DONE 0.4s'";

const tmps = [];
test.after(() => {
  for (const t of tmps) fs.rmSync(t, { recursive: true, force: true });
});

// After every case, also one whose assertion failed: no stand-in stays
// blocked on its FIFO.
const stops = [];
test.afterEach(() => {
  while (stops.length) stops.pop()();
});

// `body` is the stand-in docker's script. `$BLOCK` blocks it until the test
// releases it (release()) or kills it; its PID is in docker.pid.
// `contextSeconds` bounds the start step: generous wherever start must
// succeed, so a slow runner cannot fail it.
function setup(body, { contextSeconds = 30 } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-build-'));
  tmps.push(tmp);
  const bin = path.join(tmp, 'bin');
  const fifo = path.join(tmp, 'go');
  fs.mkdirSync(bin);
  spawnSync('mkfifo', [fifo]);
  fs.writeFileSync(
    path.join(bin, 'docker'),
    `#!/usr/bin/env bash\necho $$ > "${tmp}/docker.pid"\nBLOCK='read -r _ < "${fifo}"'\n${body}\n`,
    { mode: 0o755 },
  );
  const dir = path.join(tmp, 'build');
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    BG_CONTEXT_SECONDS: String(contextSeconds),
    BG_WAIT_SECONDS: '30',
  };
  const run = (...argv) => {
    const t0 = Date.now();
    const r = spawnSync('bash', [script, ...argv], {
      env,
      encoding: 'utf8',
      timeout: 60_000,
    });
    return { ...r, seconds: (Date.now() - t0) / 1000 };
  };
  const pidOf = (file) => Number(fs.readFileSync(file, 'utf8'));
  const dockerPid = path.join(tmp, 'docker.pid');
  stops.push(() => {
    try {
      process.kill(pidOf(dockerPid), 'SIGKILL');
    } catch {}
  });
  return {
    dir,
    start: () => run('start', dir, 'img:local', 'Dockerfile', '.'),
    wait: () => run('wait', dir),
    // Opening the FIFO for writing lets the blocked `read` return.
    release: () => fs.writeFileSync(fifo, 'go\n'),
    kill: (which) =>
      process.kill(
        pidOf(which === 'build' ? path.join(dir, 'pid') : dockerPid),
        'SIGKILL',
      ),
  };
}

test('context read, then exit 0: start and wait succeed, wait prints the log', () => {
  const b = setup(`${CONTEXT}; eval "$BLOCK"; echo built ok; exit 0`);
  const s = b.start();
  assert.equal(s.status, 0, s.stdout);
  assert.match(s.stdout, /Build context read/);
  b.release();
  const r = b.wait();
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /built ok/);
  assert.match(r.stdout, /Build ended with status 0/);
});

test('exit 0 before any context line (a fully cached build): start succeeds', () => {
  const b = setup('echo all cached; exit 0');
  const s = b.start();
  assert.equal(s.status, 0, s.stdout);
  const r = b.wait();
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /all cached/);
});

test('context line and exit 0 at once, with no block: start and wait succeed', () => {
  const b = setup(`${CONTEXT}; exit 0`);
  assert.equal(b.start().status, 0);
  assert.equal(b.wait().status, 0);
});

test('exit 3 before reading the context: start fails with the log', () => {
  const b = setup('echo "ERROR: no such Dockerfile"; exit 3');
  const s = b.start();
  assert.equal(s.status, 1);
  assert.match(s.stdout, /no such Dockerfile/);
  assert.match(s.stdout, /ended before it read its context/);
});

test('context read, then exit 3: wait returns 3 with the log', () => {
  const b = setup(`${CONTEXT}; eval "$BLOCK"; echo "ERROR: turbo build failed"; exit 3`);
  assert.equal(b.start().status, 0);
  b.release();
  const r = b.wait();
  assert.equal(r.status, 3);
  assert.match(r.stdout, /ERROR: turbo build failed/);
  assert.match(r.stdout, /Build ended with status 3/);
});

test('context read, then docker killed: wait returns 137 with the log', () => {
  const b = setup(`${CONTEXT}; echo building; eval "$BLOCK"`);
  assert.equal(b.start().status, 0);
  b.kill('docker');
  const r = b.wait();
  assert.equal(r.status, 137);
  assert.ok(r.seconds < 20, `${r.seconds} s`);
  assert.match(r.stdout, /building/);
});

test('context read, then the build process killed: wait fails at once with the log', () => {
  const b = setup(`${CONTEXT}; echo building; eval "$BLOCK"`);
  assert.equal(b.start().status, 0);
  b.kill('build');
  const r = b.wait();
  assert.equal(r.status, 1);
  assert.ok(r.seconds < 20, `${r.seconds} s`);
  assert.match(r.stdout, /building/);
  assert.match(r.stdout, /gone without a status/);
});

test('never reads the context: start fails after the bound with the log', () => {
  const b = setup('echo resolving; eval "$BLOCK"', { contextSeconds: 3 });
  const s = b.start();
  assert.equal(s.status, 1);
  assert.match(s.stdout, /resolving/);
  assert.match(s.stdout, /did not read its context within 3 s/);
});

test('files of an earlier build in the directory are not read', () => {
  const b = setup('echo "ERROR: no such Dockerfile"; exit 3');
  fs.mkdirSync(b.dir, { recursive: true });
  fs.writeFileSync(path.join(b.dir, 'log'), '#7 [internal] load build context\n#7 DONE 0.1s\n');
  fs.writeFileSync(path.join(b.dir, 'exit'), '0\n');
  const s = b.start();
  assert.equal(s.status, 1, s.stdout);
  assert.match(s.stdout, /ended before it read its context/);
  assert.doesNotMatch(s.stdout, /DONE 0\.1s/);
});
