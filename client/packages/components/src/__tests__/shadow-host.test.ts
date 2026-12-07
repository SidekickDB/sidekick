// SidekickDB: the PostCSS plugin that lets the stylesheet work inside
// StyleMe's shadow root (shadow-host.mjs), run through the package's own Vite
// config, so the test also proves the config uses it.
import fs from 'fs';
import path from 'path';
import { preprocessCSS, resolveConfig, type ResolvedConfig } from 'vite';
import { beforeAll, expect, test } from 'vitest';

const pkg = path.resolve(__dirname, '../..');
let config: ResolvedConfig;

beforeAll(async () => {
  config = await resolveConfig(
    { configFile: path.join(pkg, 'vite.config.ts'), logLevel: 'silent' },
    'build',
  );
});

async function run(css: string) {
  return (await preprocessCSS(css, path.join(pkg, 'sample.css'), config)).code;
}

test('rules for :root, html and body also match :host', async () => {
  const out = await run(
    [
      ':root { --background: white; }',
      'html { font-family: sans-serif; }',
      'body { color: black; }',
      ':root, .light { --x: 1; }',
      'html, :host { --y: 1; }',
      '@layer base { body { margin: 0; } }',
      '.dark { --background: black; }',
      'html.dark, body > div, :root .x { --z: 1; }',
    ].join('\n'),
  );
  expect(out).toContain(':root, :host {');
  expect(out).toContain('html, :host {');
  expect(out).toContain('body, :host {');
  expect(out).toContain(':root, .light, :host {');
  expect(out).toContain('body, :host { margin: 0; }');
  // A rule that already has :host, and compound selectors, are left alone.
  expect(out).not.toContain('html, :host, :host');
  expect(out).toContain('.dark { --background: black; }');
  expect(out).toContain('html.dark, body > div, :root .x { --z: 1; }');
});

test("Tailwind's @property fallback applies without its @supports", async () => {
  const out = await run(
    `@layer properties {
  @supports ((-webkit-hyphens: none) and (not (margin-trim: inline))) {
    *, ::before, ::after, ::backdrop { --tw-border-style: solid; }
  }
}
@supports (display: grid) { .grid-x { display: grid; } }`,
  );
  expect(out).toMatch(
    /@layer properties \{\s*\*, ::before, ::after, ::backdrop \{ --tw-border-style: solid; \}\s*\}/,
  );
  // Any other @supports stays.
  expect(out).toContain('@supports (display: grid)');
});

test('every :root, html and body rule of Solid Glass gains :host', async () => {
  const css = fs.readFileSync(
    path.join(pkg, 'src/styles/solid-glass/solid-glass.css'),
    'utf8',
  );
  const out = await run(css);
  const before = css.match(/^\s*(:root|html|body) \{/gm) ?? [];
  expect(before.length).toBeGreaterThanOrEqual(3);
  expect(out.match(/^\s*(:root|html|body) \{/gm)).toBeNull();
  expect(out.match(/^\s*(:root|html|body), :host \{/gm)).toHaveLength(
    before.length,
  );
});
