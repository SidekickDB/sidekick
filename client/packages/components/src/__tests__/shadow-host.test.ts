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

// :root and html map to the host; body maps to StyleMe's container div, which
// carries the dark class, so the page colours follow the theme and the host
// paints nothing.
test('rules for :root and html also match :host, body the container', async () => {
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
  expect(out).toContain('body, [data-sidekick-body] {');
  expect(out).toContain(':root, .light, :host {');
  expect(out).toContain('body, [data-sidekick-body] { margin: 0; }');
  expect(out).not.toContain('body, :host');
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

test('every :root, html and body rule of Solid Glass gains its shadow-root match', async () => {
  const css = fs.readFileSync(
    path.join(pkg, 'src/styles/solid-glass/solid-glass.css'),
    'utf8',
  );
  const out = await run(css);
  const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;
  const roots = count(css, /^\s*(:root|html) \{/gm);
  const bodies = count(css, /^\s*body \{/gm);
  expect(roots).toBeGreaterThanOrEqual(2);
  expect(bodies).toBeGreaterThanOrEqual(1);
  expect(count(out, /^\s*(:root|html|body) \{/gm)).toBe(0);
  expect(count(out, /^\s*(:root|html), :host \{/gm)).toBe(roots);
  expect(count(out, /^\s*body, \[data-sidekick-body\] \{/gm)).toBe(bodies);
});
