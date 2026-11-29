// Runs the check for old variable names from self-hosting/UPGRADE.md
// ("Upgrading an existing deployment") exactly as written, in each shell
// installed here (sh, bash, zsh, dash), on several .env shapes: it prints the
// names still to rename, never a value, and leaves .env as it was. The check
// is part of the permanent upgrade steps; this test lives as long as it does.
// Run with: node --test scripts/self-hosting/old-names.test.mjs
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
const readme = fs.readFileSync(
  path.join(root, 'self-hosting/UPGRADE.md'),
  'utf8',
);

// The first ```sh block after the bullet that introduces the check, with the
// list indentation removed.
function readmeCommand() {
  const start = readme.indexOf('Settings are now read only under their');
  assert.ok(start > 0, 'no bullet about the old variable names');
  const m = readme.slice(start).match(/\n( *)```sh\n([\s\S]*?)\n\1```/);
  assert.ok(m, 'no ```sh block after the bullet');
  return m[2]
    .split('\n')
    .map((line) => line.slice(m[1].length))
    .join('\n');
}

// The prefix from before the rename, spelled in two parts so that the rename
// leaves it alone.
const OLD = 'INSTANT' + '_';

const shells = ['sh', 'bash', 'zsh', 'dash'].filter(
  (s) => spawnSync(s, ['-c', 'true']).status === 0,
);

const shapes = [
  {
    name: 'old names, with and without a framework prefix',
    env:
      `POSTGRES_PASSWORD=pw\n${OLD}RUNTIME_MODE=self-hosted\n` +
      `SIDEKICK_NREPL=true\nNEXT_PUBLIC_${OLD}APP_ID=secret-app\n` +
      `${OLD}DASHBOARD_EMAIL_SENDER_EMAIL=a=b@example.com\n`,
    want: [
      `${OLD}RUNTIME_MODE`,
      `NEXT_PUBLIC_${OLD}APP_ID`,
      `${OLD}DASHBOARD_EMAIL_SENDER_EMAIL`,
    ],
  },
  {
    name: 'export, indented lines and spaces before =',
    env: `export ${OLD}NREPL=true\n  VITE_${OLD}APP_ID=x\n${OLD}BACKEND_URL = http://x\n`,
    want: [`${OLD}NREPL`, `VITE_${OLD}APP_ID`, `${OLD}BACKEND_URL`],
  },
  {
    name: 'comments and look-alikes are not reported',
    env:
      `# ${OLD}RUNTIME_MODE=self-hosted\nMY_${OLD}X=1\n` +
      `${OLD.slice(0, -1)}LY_X=1\n${OLD}=1\nSIDEKICK_RUNTIME_MODE=self-hosted\n`,
    want: [],
  },
  {
    name: 'only new names: prints nothing',
    env: 'SIDEKICK_RUNTIME_MODE=self-hosted\nSIDEKICK_NREPL=false\n',
    want: [],
  },
];

test('at least sh and bash are available', () => {
  assert.ok(shells.includes('sh') && shells.includes('bash'), shells.join());
});

for (const shell of shells) {
  for (const shape of shapes) {
    test(`${shell}: ${shape.name}`, () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidekick-old-names-'));
      try {
        const env = path.join(dir, '.env');
        fs.writeFileSync(env, shape.env, { mode: 0o600 });
        const r = spawnSync(shell, ['-c', readmeCommand()], {
          cwd: dir,
          encoding: 'utf8',
        });
        assert.equal(r.status, 0, r.stderr);
        assert.equal(r.stderr, '');
        assert.deepEqual(r.stdout.split('\n').filter(Boolean), shape.want);
        for (const value of ['self-hosted', 'secret-app', 'example.com', 'http']) {
          assert.ok(!r.stdout.includes(value), `printed a value: ${r.stdout}`);
        }
        assert.equal(fs.readFileSync(env, 'utf8'), shape.env);
        assert.deepEqual(fs.readdirSync(dir), ['.env']);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
}
