import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDocsLinks,
  headingIds,
  resolvePage,
  slugify,
  slugifyWithCounter,
} from './check-docs-links.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(ROOT, 'scripts/docs/check-docs-links.mjs');
const DOCS = join(ROOT, 'client/www/app/docs');

// Outputs of @sindresorhus/slugify 2.2.1 for headings of the docs pages.
test('slugify agrees with @sindresorhus/slugify on real headings', () => {
  const cases = [
    ['Listen to SidekickDB connection status.', 'listen-to-sidekick-db-connection-status'],
    ['2. Frontend: db.auth.signInWithToken', '2-frontend-db-auth-sign-in-with-token'],
    ['Authenticated Endpoints', 'authenticated-endpoints'],
    ['CLI & SDK', 'cli-and-sdk'],
    ['waitUntil', 'wait-until'],
    ['1. Frontend: user.refresh_token', '1-frontend-user-refresh-token'],
    ['1) Namespaces', '1-namespaces'],
    ['3. Add some code!', '3-add-some-code'],
    ['Additional Auth APIs', 'additional-auth-apis'],
    ['Cursors and Typing Indicators (React only)', 'cursors-and-typing-indicators-react-only'],
    ['Configure S3', 'configure-s3'],
    ['PresencePeer Type', 'presence-peer-type'],
    ['SidekickDB MCP Server', 'sidekick-db-mcp-server'],
    ['Building LLM chat apps with the Vercel AI SDK', 'building-llm-chat-apps-with-the-vercel-ai-sdk'],
    ['Step 1: Create App ID', 'step-1-create-app-id'],
    ['OAuth2 IDs', 'o-auth2-ids'],
    ["Don't do this", 'dont-do-this'],
    ['Version ^2.0', 'version-2-0'],
    ['a^b', 'ab'],
    ['x`y', 'xy'],
    ['2. Backend: auth.verifyToken', '2-backend-auth-verify-token'],
  ];
  for (const [text, id] of cases) assert.equal(slugify(text), id, text);
});

test('slugifyWithCounter agrees with @sindresorhus/slugify', () => {
  const counter = slugifyWithCounter();
  const ids = ['Setup', 'Setup', 'Example 2', 'Setup', 'Example', 'Example', 'Example 2'].map(counter);
  assert.deepEqual(ids, ['setup', 'setup-2', 'example-2', 'setup-3', 'example', 'example-2', 'example-2-2']);
});

test('headingIds follows the site rules', () => {
  const page = [
    '---',
    'title: Not a heading',
    '---',
    '## Setup',
    '```bash',
    '# Install SidekickDB',
    '## Setup',
    '```',
    '### `db.transact` and **friends**',
    '## Setup',
    '{% conditional param="method" value="web" %}',
    '## Inside',
    '## Setup',
    '{% /conditional %}',
    '#### Plain h4',
    '#### `code` h4',
    '#### Custom {% #my-id %}',
    '## Café',
  ].join('\n');
  const { ids, problems } = headingIds(page);
  assert.deepEqual(
    [...ids].sort(),
    ['db-transact-and-friends', 'inside', 'my-id', 'plain-h4', 'setup', 'setup-2'].sort(),
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0], /line 18: heading "Café" has a non-ASCII character/);
});

test('resolvePage follows the docs routes', () => {
  const at = (p) => resolvePage(DOCS, p).page?.slice(DOCS.length);
  assert.equal(at(''), '/page.md');
  assert.equal(at('/auth.md'), '/auth/page.md');
  assert.equal(at('/auth/guest-auth.md'), '/auth/guest-auth/page.md');
  assert.equal(at('/auth/magic-codes.md'), '/auth/magic-codes/[[...tab]]/page.md');
  assert.equal(at('/auth/apple'), '/auth/apple/[[...tab]]/page.md');
  assert.equal(at('/auth/apple/web-popup'), '/auth/apple/[[...tab]]/page.md');
  assert.equal(at('/auth/apple/native'), '/auth/apple/[[...tab]]/page.md');
  assert.equal(at('/no-such-page'), undefined);
  assert.equal(at('/auth/guest-auth/extra'), undefined);
  // The tab routes set dynamicParams = false: only the listed tabs exist,
  // and gen-md-docs.ts writes one Markdown copy per page, without a tab.
  assert.match(resolvePage(DOCS, '/auth/apple/bogus').error, /serves only: \(none\), web-popup, web-redirect, native/);
  assert.equal(at('/auth/apple/web-popup/extra'), undefined);
  assert.match(resolvePage(DOCS, '/auth/apple/web-popup.md').error, /no Markdown copy/);
});

test('a dynamic folder without a static list of paths is reported', () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-routes-'));
  try {
    for (const [route, layout] of [
      ['open', 'export function generateStaticParams() { return [{ tab: [] }]; }'],
      ['listed', "export const dynamicParams = false;\nexport function generateStaticParams() { return [{ tab: ['a'] }]; }"],
    ]) {
      mkdirSync(join(dir, route, '[[...tab]]'), { recursive: true });
      writeFileSync(join(dir, route, '[[...tab]]', 'page.md'), '## A\n');
      writeFileSync(join(dir, route, '[[...tab]]', 'layout.tsx'), layout);
    }
    assert.match(resolvePage(dir, '/open').error, /\[\[\.\.\.tab\]\] has no static list of paths/);
    assert.ok(resolvePage(dir, '/listed/a').page);
    assert.match(resolvePage(dir, '/listed').error, /serves only: a$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a broken anchor fails and names the line that emits it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-links-'));
  try {
    const write = (path, text) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    write('client/www/app/docs/patterns/page.md', '## Listen to SidekickDB connection status.\n');
    write(
      'client/packages/core/src/index.ts',
      [
        '/**',
        ' * @see https://sidekickdb.co/docs/patterns#listen-to-sidekick-db-connection-status',
        ' * @see https://sidekickdb.co/docs/patterns#connection-status',
        ' */',
      ].join('\n'),
    );
    write('client/packages/core/src/__tests__/a.test.ts', '// https://sidekickdb.co/docs/missing\n');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '.'], { cwd: dir });

    const run = spawnSync(process.execPath, [SCRIPT, '--root', dir], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.equal(
      run.stdout.split('\n')[0],
      'client/packages/core/src/index.ts:3: https://sidekickdb.co/docs/patterns#connection-status: no heading in client/www/app/docs/patterns/page.md has the id "connection-status"',
    );
    assert.match(run.stdout, /2 links, 2 distinct URLs, 2 with an anchor; 1 problem\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every docs link the repository emits resolves', () => {
  const { urls, problems } = checkDocsLinks(ROOT);
  assert.deepEqual(problems, []);
  assert.ok(urls >= 57, `only ${urls} distinct URLs found`);
});
