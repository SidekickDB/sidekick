// Runs the retry helper of server/Dockerfile.self-hosted, exactly as written
// in its heredoc, under each POSIX shell installed here, with a stand-in
// `sleep` that records its argument instead of waiting. Nothing is fetched.
// Run with: node --test scripts/self-hosting/*.test.mjs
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
const dockerfile = fs.readFileSync(
  path.join(root, 'server/Dockerfile.self-hosted'),
  'utf8',
);

function helper() {
  const m = dockerfile.match(
    /^COPY --chmod=0755 <<'EOF' \/usr\/local\/bin\/retry\n([\s\S]*?)\nEOF$/m,
  );
  assert.ok(m, 'no retry heredoc in server/Dockerfile.self-hosted');
  return m[1] + '\n';
}

const shells = ['sh', 'bash', 'dash'].filter(
  (s) => spawnSync(s, ['-c', 'true']).status === 0,
);

// A command that fails `fails` times (exit status `status`, a message on
// stderr), then succeeds. The count lives in a file, as each attempt is a new
// process.
function setup(fails, status) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dockerfile-retry-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(dir, 'retry'), helper());
  fs.writeFileSync(
    path.join(bin, 'sleep'),
    `#!/bin/sh\necho "$1" >> "${dir}/sleeps"\n`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(bin, 'fetch'),
    `#!/bin/sh
echo run >> "${dir}/runs"
if [ "$(wc -l < "${dir}/runs")" -le ${fails} ]; then
  echo "Could not transfer artifact: status code: 429, reason phrase: Too Many Requests (args: $*)" >&2
  exit ${status}
fi
echo "resolved (args: $*)"
`,
    { mode: 0o755 },
  );
  const lines = (f) =>
    fs.existsSync(path.join(dir, f))
      ? fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n')
      : [];
  const run = (shell) =>
    spawnSync(shell, [path.join(dir, 'retry'), 'fetch', '-X:deps', 'a b'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
  return { run, runs: () => lines('runs').length, sleeps: () => lines('sleeps') };
}

test('at least sh is available', () => {
  assert.ok(shells.includes('sh'), shells.join());
});

for (const shell of shells) {
  test(`${shell}: success at the first attempt, no wait`, () => {
    const t = setup(0, 1);
    const r = t.run(shell);
    assert.equal(r.status, 0);
    assert.equal(t.runs(), 1);
    assert.deepEqual(t.sleeps(), []);
    assert.equal(r.stdout, 'resolved (args: -X:deps a b)\n');
    assert.equal(r.stderr, 'retry: attempt 1 of 3: fetch -X:deps a b\n');
  });

  test(`${shell}: two failures, then success`, () => {
    const t = setup(2, 1);
    const r = t.run(shell);
    assert.equal(r.status, 0);
    assert.equal(t.runs(), 3);
    assert.deepEqual(t.sleeps(), ['30', '30']);
    assert.match(r.stderr, /retry: attempt 2 of 3: fetch -X:deps a b\n/);
    assert.match(r.stderr, /retry: attempt 3 of 3: fetch -X:deps a b\n/);
  });

  test(`${shell}: always failing, three attempts, the command's exit status`, () => {
    const t = setup(99, 7);
    const r = t.run(shell);
    assert.equal(r.status, 7);
    assert.equal(t.runs(), 3);
    assert.deepEqual(t.sleeps(), ['30', '30']);
    assert.equal(r.stdout, '');
    assert.equal(
      r.stderr.match(/status code: 429, reason phrase: Too Many Requests/g)
        .length,
      3,
    );
    assert.match(
      r.stderr,
      /retry: fetch -X:deps a b failed with exit status 7 after 3 attempts\n$/,
    );
  });
}

// Each clojure command runs through the helper; joined with &&, the first
// one that still fails ends the RUN with its exit status.
test('the dependency steps run through the helper, commands unchanged', () => {
  const runs = dockerfile
    .replace(/ \\\n\s*/g, ' ')
    .match(/^RUN .*clojure .*$/gm);
  assert.deepEqual(runs, [
    'RUN retry clojure -P && retry clojure -P -X:deps && retry clojure -P -T:build',
    'RUN retry clojure -X:deps tree',
    'RUN retry clojure -T:build uber',
  ]);
});
