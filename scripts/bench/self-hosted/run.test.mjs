// run.mjs refuses a measurement of fewer than 3 samples and allows 1 only
// as a harness check. Only argument errors are run here: they exit before
// anything touches Docker.
// Run: node --test scripts/bench/self-hosted/run.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const runMjs = fileURLToPath(new URL('./run.mjs', import.meta.url));
const run = (...argv) =>
  spawnSync(process.execPath, [runMjs, ...argv], {
    encoding: 'utf8',
    timeout: 10_000,
  });

for (const n of ['1', '2', 'x']) {
  test(`a measurement refuses --samples ${n}`, () => {
    const r = run('--samples', n);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--samples must be at least 3/);
  });
}

test('a harness check refuses 0 samples', () => {
  const r = run('--check', '--samples', '0');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--samples must be a whole number, at least 1/);
});

test('a harness check runs one mode', () => {
  const r = run('--check', '--samples', '1', '--modes', 'default,self-hosted');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--check runs one mode/);
});
