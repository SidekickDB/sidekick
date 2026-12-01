// Smoke tests for server-tests.sh against this checkout's
// .github/workflows/clojure.yml, with a stand-in for docker, so they need no
// Docker and fail when a change to clojure.yml leaves the script behind.
// Run with: node --test scripts/server-tests.test.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/server-tests.sh');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/clojure.yml'), 'utf8');
const config = fs.readFileSync(path.join(root, 'server/src/sidekick/config.clj'), 'utf8');
const job = workflow.slice(workflow.indexOf('\n  clj-check:'));

// Values the runs must carry, read from clojure.yml. A value missing here
// leaves it undefined: the script's exit status is checked first, so its own
// message says what is missing, and the dry run then fails on any value the
// script read but this file did not.
const read = (re) => job.match(re)?.[1];
const pgImage = read(/^ +image: *(\S+) *$/m);
const java = read(/^ +java-version: *['"]?(\d+)['"]? *$/m);
const testDatabaseUrl = read(/- name: Run Clojure tests\n[\s\S]*?DATABASE_URL: "([^"]*)"/);
const prepDatabaseUrl = read(/- name: Prepare database\n[\s\S]*?DATABASE_URL: "([^"]*)"/);
const nodeCount = read(/^ +NODE_COUNT: *"?(\d+)"? *$/m);
const migrateVersion = read(/download\/(v[0-9.]+)\//);

// Records every call in $DOCKER_LOG, with the files given to --env-file, and
// answers like a run whose steps all pass. STUB_RESULT=timeout or oom makes
// the test container end as timeout(1) or the kernel's OOM killer would,
// prepfail makes "Prepare database" fail, and hang keeps the test log open.
// STUB_NCPU is what docker info reports as Docker's CPU count (none if unset).
const recordingDocker = `#!/bin/sh
printf 'docker %s\\n' "$*" >> "$DOCKER_LOG"
prev=
for a in "$@"; do
  if [ "$prev" = --env-file ]; then { echo "env-file:"; cat "$a"; } >> "$DOCKER_LOG"; fi
  prev=$a
done
case "$1 $3" in
  "inspect {{.State.Running}}") echo false ;;
  "inspect {{.State.ExitCode}}") [ "$STUB_RESULT" = prepfail ] && echo 1 || echo 0 ;;
  "inspect {{.State.OOMKilled}}") [ "$STUB_RESULT" = oom ] && echo true || echo false ;;
esac
[ "$1 $2 $STUB_RESULT" = "logs -f hang" ] && exec sleep 5
[ "$1" = info ] && [ -n "$STUB_NCPU" ] && echo "$STUB_NCPU"
case "$1:$STUB_RESULT" in
  create:*) echo stub-container ;;
  wait:timeout) echo 124 ;;
  wait:oom) echo 137 ;;
  wait:*) echo 0 ;;
  logs:timeout|logs:oom) echo "Testing sidekick.config-test" ;;
  logs:*) printf 'Ran 1 tests containing 1 assertions.\\n0 failures, 0 errors.\\n' ;;
esac
exit 0
`;
const failingDocker = `#!/bin/sh
printf 'docker %s\\n' "$*" >> "$DOCKER_LOG"
echo "stub docker called: $*" >&2
exit 97
`;

const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function tmpdir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-tests-smoke-'));
  dirs.push(dir);
  return dir;
}

// Runs the script with `docker` (a stub's source, or null for none at all)
// first on PATH. With docker null, PATH holds only the tools the parse needs.
function run(args, { docker = failingDocker, scriptPath = script, env = {} } = {}) {
  const dir = tmpdir();
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  let PATH = `${bin}:${process.env.PATH}`;
  if (docker) {
    fs.writeFileSync(path.join(bin, 'docker'), docker, { mode: 0o755 });
  } else {
    for (const tool of ['awk', 'sed', 'grep', 'head', 'wc', 'cat', 'dirname']) {
      const found = spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
      assert.ok(found, `${tool} not found`);
      fs.symlinkSync(found, path.join(bin, tool));
    }
    PATH = bin;
  }
  const log = path.join(dir, 'docker.log');
  const res = spawnSync('/bin/sh', [scriptPath, ...args], {
    encoding: 'utf8',
    env: { PATH, TMPDIR: dir, DOCKER_LOG: log, ...env },
  });
  return { ...res, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

// A copy of the script in a scratch checkout whose clojure.yml and config.clj
// are `edit`ed.
function scratchCheckout({ wf = (s) => s, clj = (s) => s } = {}) {
  const dir = tmpdir();
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const wfText = wf(workflow);
  const cljText = clj(config);
  assert.ok(wfText !== workflow || cljText !== config, 'the edit changed nothing');
  write('.github/workflows/clojure.yml', wfText);
  write('server/src/sidekick/config.clj', cljText);
  write('scripts/server-tests.sh', fs.readFileSync(script, 'utf8'));
  return path.join(dir, 'scripts/server-tests.sh');
}

test('sh -n and shellcheck -s sh', () => {
  const syntax = spawnSync('sh', ['-n', script], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);
  const lint = spawnSync('shellcheck', ['-s', 'sh', script], { encoding: 'utf8' });
  assert.ifError(lint.error);
  assert.equal(lint.status, 0, lint.stdout + lint.stderr);
});

test('--help exits 0 without docker', () => {
  const res = run(['--help']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /^Usage: scripts\/server-tests\.sh /);
  assert.match(res.stdout, /^  --cpus N /m);
  assert.equal(res.calls, '');
});

for (const [name, docker] of [['a docker that fails', failingDocker], ['no docker on PATH', null]]) {
  test(`--dry-run reads clojure.yml and calls no docker (${name})`, () => {
    const res = run(['--dry-run', '-n', 'sidekick.config-test'], { docker, env: { SERVER_TESTS_CPUS: '4' } });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    assert.equal(res.calls, '');
    const expected = { pgImage, java, testDatabaseUrl, prepDatabaseUrl, nodeCount, migrateVersion };
    for (const [key, value] of Object.entries(expected))
      assert.ok(value !== undefined, `${key} not found in clojure.yml by this test; update its read()`);
    const lines = res.stdout.split('\n');
    for (const line of [
      `Postgres image: ${pgImage}`,
      `migrate image: migrate/migrate:${migrateVersion}`,
      `DATABASE_URL=${prepDatabaseUrl}`,
      `DATABASE_URL=${testDatabaseUrl}`,
      `Test image: clojure:temurin-${java}-tools-deps-trixie`,
      `Test env (NODE_COUNT=${nodeCount}):`,
      'CPUs: tests 4, Postgres 2 (0: no cap)',
      'Runner options: -n sidekick.config-test',
    ])
      assert.ok(lines.includes(line), `missing line: ${line}\n${res.stdout}`);
  });
}

test('a run passes the workflow image and env to docker', () => {
  const res = run(['--shard', '1', '-n', 'sidekick.config-test'], { docker: recordingDocker });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /^== PASSED$/m);
  const calls = res.calls.split('docker ').filter(Boolean);
  assert.match(calls[0], /^ps -aq --filter name=sk-servertests\n$/);
  const pg = calls.find((c) => c.startsWith('run -d --name sk-servertests-pg '));
  assert.ok(pg?.includes(` ${pgImage}\n`), res.calls);
  assert.match(pg, /^POSTGRES_USER=\S+$/m);
  const prep = calls.find((c) => c.startsWith('run -d --name sk-servertests-prep '));
  assert.ok(prep?.includes(`DATABASE_URL=${prepDatabaseUrl}\n`), res.calls);
  const tests = calls.find((c) => c.startsWith('run -d --name sk-servertests-run '));
  assert.ok(tests?.includes(` clojure:temurin-${java}-tools-deps-trixie /run.sh -n sidekick.config-test\n`), res.calls);
  for (const line of [`DATABASE_URL=${testDatabaseUrl}`, 'TEST=true', 'NODE_INDEX=1', `NODE_COUNT=${nodeCount}`])
    assert.match(tests, new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
});

// The containers' anonymous volumes (Postgres's image declares one) go with
// them: every docker rm carries -v, and there is at least one.
function assertRemovesVolumes(calls) {
  const rms = calls.split('\n').filter((c) => c.startsWith('docker rm '));
  assert.ok(rms.length > 0, calls);
  for (const rm of rms) assert.match(rm, /^docker rm (-f )?-v /, calls);
  assert.doesNotMatch(calls, /^docker volume rm /m);
}

for (const [name, args, env, status] of [
  ['a passing run', ['-n', 'sidekick.config-test'], {}, 0],
  ['every shard', ['--all-shards', '-n', 'sidekick.config-test'], {}, 0],
  ['a timeout', ['-n', 'sidekick.config-test'], { STUB_RESULT: 'timeout' }, 124],
  ['out of memory', ['-n', 'sidekick.config-test'], { STUB_RESULT: 'oom' }, 1],
  ['a failing "Prepare database"', ['-n', 'sidekick.config-test'], { STUB_RESULT: 'prepfail' }, 2],
]) {
  test(`containers are removed with their volumes: ${name}`, () => {
    const res = run(args, { docker: recordingDocker, env });
    assert.equal(res.status, status, res.stdout + res.stderr);
    assertRemovesVolumes(res.calls);
  });
}

test('containers are removed with their volumes: interrupted', async () => {
  const dir = tmpdir();
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), recordingDocker, { mode: 0o755 });
  const log = path.join(dir, 'docker.log');
  const child = spawn('/bin/sh', [script, '-n', 'sidekick.config-test'], {
    stdio: 'ignore',
    env: { PATH: `${bin}:${process.env.PATH}`, TMPDIR: dir, DOCKER_LOG: log, STUB_RESULT: 'hang' },
  });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
  for (let i = 0; i < 100 && !/^docker logs -f /m.test(calls()); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(calls(), /^docker logs -f /m, 'the run did not reach the tests');
  child.kill('SIGINT');
  assert.equal(await exited, 130);
  const after = calls().slice(calls().indexOf('docker logs -f '));
  assert.match(after, /^docker rm -f -v sk-servertests-run sk-servertests-prep sk-servertests-probe sk-servertests-pg$/m);
  assertRemovesVolumes(calls());
});

test('--cpus caps the containers, Postgres at half', () => {
  const res = run(['--cpus', '3', '-n', 'sidekick.config-test'], { docker: recordingDocker });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const runs = res.calls.split('\n').filter((c) => c.startsWith('docker run '));
  for (const [name, cpus] of [['run', 3], ['probe', 3], ['pg', 1.5], ['prep', 1.5]])
    assert.ok(runs.some((c) => c.includes(`--name sk-servertests-${name} `) && c.includes(` --cpus ${cpus} `)), `${name}:\n${res.calls}`);
});

test('--cpus defaults to a cap of at least 2, and max or 0 lifts it', () => {
  const capOf = (calls) => Number(calls.match(/--name sk-servertests-run .*--cpus (\S+) /)?.[1]);
  const byDefault = run(['-n', 'sidekick.config-test'], { docker: recordingDocker });
  assert.equal(byDefault.status, 0, byDefault.stderr);
  assert.ok(capOf(byDefault.calls) >= 2, byDefault.calls);
  for (const env of [{ SERVER_TESTS_CPUS: 'max' }, { SERVER_TESTS_CPUS: '0' }]) {
    const res = run(['-n', 'sidekick.config-test'], { docker: recordingDocker, env });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(capOf(res.calls), 0, res.calls);
  }
  const bad = run(['--cpus', 'all', '--dry-run']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--cpus needs a number of CPUs, 0 or max/);
});

for (const [ncpu, tests, pg] of [['4', 2, 2 / 2], ['2', 2, 1], ['1', 1, 1]]) {
  test(`the default cap fits a Docker VM with ${ncpu} CPUs`, () => {
    const res = run(['-n', 'sidekick.config-test'], { docker: recordingDocker, env: { STUB_NCPU: ncpu } });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const runs = res.calls.split('\n').filter((c) => c.startsWith('docker run '));
    for (const [name, cpus] of [['run', tests], ['probe', tests], ['pg', pg], ['prep', pg]])
      assert.ok(runs.some((c) => c.includes(`--name sk-servertests-${name} `) && c.includes(` --cpus ${cpus} `)), `${name}:\n${res.calls}`);
  });
}

test('--cpus above Docker\'s CPU count stops before any container', () => {
  const res = run(['--cpus', '8', '-n', 'sidekick.config-test'], { docker: recordingDocker, env: { STUB_NCPU: '4' } });
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /--cpus 8 is more than the 4 CPUs Docker has \(docker info\); use 4 or less, or max/);
  assert.doesNotMatch(res.calls, /^docker (run|create|volume|network) /m);
  const max = run(['--cpus', 'max', '-n', 'sidekick.config-test'], { docker: recordingDocker, env: { STUB_NCPU: '4' } });
  assert.equal(max.status, 0, max.stderr);
});

test('a test container killed at its time limit is reported as timed out', () => {
  const res = run(['-n', 'sidekick.config-test'], { docker: recordingDocker, env: { STUB_RESULT: 'timeout' } });
  assert.equal(res.status, 124, res.stderr);
  assert.match(res.stderr, /timed out after 20 min/);
});

test('a test container killed for memory is reported as out of memory', () => {
  const res = run(['-n', 'sidekick.config-test'], { docker: recordingDocker, env: { STUB_RESULT: 'oom' } });
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /ran out of memory \(the test container was killed, exit 137\)/);
  assert.doesNotMatch(res.stderr, /timed out/);
});

// Each change to clojure.yml or config.clj that the script no longer matches
// stops it with exit 2 before any docker call.
const sub = (from, to) => (s) => s.replace(from, to);
for (const [name, edit, message] of [
  ['clj-check job renamed', { wf: sub('\n  clj-check:', '\n  clj-tests:') }, /no clj-check job/],
  ['service image removed', { wf: sub(/^ +image: .*\n/m, '') }, /no service image in clj-check/],
  [
    '"Prepare database" renamed',
    { wf: sub('- name: Prepare database', '- name: Set up database') },
    /no "Prepare database" step with a run block/,
  ],
  [
    '"Prepare database" without DATABASE_URL',
    { wf: sub(/(- name: Prepare database\n +env:\n) +DATABASE_URL: .*\n/, '$1') },
    /no DATABASE_URL in "Prepare database"/,
  ],
  [
    'migrate download changed',
    { wf: sub(/releases\/download\/v[0-9.]+\//, 'releases/latest/download/') },
    /"Prepare database" no longer downloads migrate as expected/,
  ],
  [
    '"Run Clojure tests" renamed',
    { wf: sub('- name: Run Clojure tests', '- name: Run server tests') },
    /"Run Clojure tests" runs 'nothing', not 'clojure -M:test'/,
  ],
  [
    'test command changed',
    { wf: sub(/run: clojure -M:test$/m, 'run: clojure -M:test:ci') },
    /"Run Clojure tests" runs 'clojure -M:test:ci', not 'clojure -M:test'/,
  ],
  [
    'test working directory changed',
    { wf: sub(/(- name: Run Clojure tests\n +working-directory:) server/, '$1 server/src') },
    /"Run Clojure tests" runs in 'server\/src', not 'server'/,
  ],
  [
    'DNS-over-HTTPS list missing',
    { clj: sub('(def default-dns-over-https-urls', '(def doh-urls') },
    /no default-dns-over-https-urls in server\/src\/sidekick\/config\.clj/,
  ],
]) {
  test(`stops with exit 2: ${name}`, () => {
    const res = run(['--dry-run'], { scriptPath: scratchCheckout(edit) });
    assert.equal(res.status, 2, res.stdout + res.stderr);
    assert.match(res.stderr, message);
    assert.equal(res.calls, '');
  });
}
