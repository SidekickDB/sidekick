// SidekickDB: the dashboard's style. Solid Glass's own stylesheet
// (styles/solid-glass/solid-glass.css, unmodified) is loaded only through
// styles/dashboard.css, which only the hook module imports. The bridge rules
// in styles/sidekick-glass.css are imported by globals.css, which the docs and
// every other page share: they must reach only the dashboard, which carries
// `.sidekick-glass` on <html> (lib/hooks/useSidekickGlass.ts).
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { expect, test } from 'vitest';

const www = path.resolve(__dirname, '..');
const css = fs
  .readFileSync(path.join(www, 'styles/sidekick-glass.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

// The selectors of every style rule, at the top level and inside @media.
function selectors(text: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let prelude = '';
  const open: boolean[] = [];
  for (const ch of text) {
    if (ch === '{') {
      const head = prelude.trim();
      const isAtRule = head.startsWith('@');
      if (!isAtRule) found.push(head);
      open.push(isAtRule);
      depth++;
      prelude = '';
    } else if (ch === '}') {
      open.pop();
      depth--;
      prelude = '';
    } else if (depth === 0 || open[open.length - 1]) {
      prelude += ch;
    }
  }
  return found;
}

// A selector list split at its commas, leaving those inside brackets alone.
function topLevelParts(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let part = '';
  for (const ch of selector) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(part);
      part = '';
    } else {
      part += ch;
    }
  }
  parts.push(part);
  return parts;
}

test('every rule is scoped to .sidekick-glass', () => {
  const all = selectors(css);
  expect(all.length).toBeGreaterThan(3);
  for (const selector of all) {
    for (const part of topLevelParts(selector)) {
      expect(part.trim(), selector).toMatch(/^\.sidekick-glass(?![\w-])/);
    }
  }
});

// A component picks its text colour for its own face. A rule here that
// repainted the face of a menu or a tooltip would leave some text unreadable.
test('no rule repaints a face or a border', () => {
  // Properties, not the custom properties that happen to end the same way.
  expect(css).not.toMatch(/(?<![-\w])background(-color)?\s*:/);
  expect(css).not.toMatch(/(?<![-\w])border(-[a-z-]+)?\s*:/);
  expect(css).not.toMatch(/(?<![-\w])color\s*:/);
});

test('the file has no at-rule that reaches outside the scope', () => {
  expect(css.match(/@[a-z-]+/g)).toBeNull();
});

// Solid Glass's stylesheet defines these, in :root and .dark. A rule here
// under `.sidekick-glass.dark` would out-rank its `.dark`.
test('the bridge sets only the grey scales, no Solid Glass token', () => {
  const properties = css.match(/--[\w-]+(?=\s*:)/g) ?? [];
  expect(properties.length).toBeGreaterThan(0);
  for (const property of properties) {
    expect(property).toMatch(
      /^--(color-(gray|neutral|slate)-\d+|sidekick-grey-\d+)$/,
    );
  }
});

// shadcn/ui's popups are drawn on `.bg-popover`, which Solid Glass finishes.
// The bridge's shadow on roles must not win over it.
test('the edge finish leaves shadcn/ui popups to Solid Glass', () => {
  const rules = selectors(css).filter((s) => s.includes("[role='menu']"));
  expect(rules).toHaveLength(1);
  expect(rules[0]).toMatch(/\):not\(\.bg-popover\)$/);
});

test('globals.css imports it, and the hook adds and removes the class', () => {
  const globals = fs.readFileSync(path.join(www, 'styles/globals.css'), 'utf8');
  expect(globals).toContain("@import './sidekick-glass.css';");

  const hook = fs.readFileSync(
    path.join(www, 'lib/hooks/useSidekickGlass.ts'),
    'utf8',
  );
  expect(hook).toContain("import '@/styles/dashboard.css';");
  expect(hook).toContain("classList.add('sidekick-glass')");
  expect(hook).toContain("classList.remove('sidekick-glass')");
});

test('the dashboard pages call the hook', () => {
  for (const file of [
    'components/dash/MainDashLayout.tsx',
    'pages/_devtool/index.tsx',
    'pages/dash/glass.tsx',
    'pages/dash/oauth/callback.tsx',
    'pages/platform/oauth/start.tsx',
  ]) {
    const text = fs.readFileSync(path.join(www, file), 'utf8');
    expect(text, file).toMatch(/^\s*useSidekickGlass\(\);$/m);
  }
});

// Two elements written in different grey scales must not show two greys.
test('gray, neutral and slate are one scale, in both themes', () => {
  const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
  for (const step of steps) {
    for (const name of ['gray', 'neutral', 'slate']) {
      expect(css).toContain(
        `--color-${name}-${step}: var(--sidekick-grey-${step});`,
      );
    }
    const defined = css.match(
      new RegExp(`--sidekick-grey-${step}: oklch\\(`, 'g'),
    );
    expect(defined, `grey ${step}`).toHaveLength(2);
  }
});

test('the vendored Solid Glass stylesheet is the registry file, unmodified', () => {
  const dir = path.join(www, 'styles/solid-glass');
  // Read as latin1 so every byte is hashed as it is on disk.
  const file = fs.readFileSync(path.join(dir, 'solid-glass.css'), 'latin1');
  expect(crypto.createHash('sha256').update(file, 'latin1').digest('hex')).toBe(
    'c3c9e4e739f2b3f991d2412c07970f53df4a54f9d416ec3e8e1c0d5261e84bc3',
  );
  expect(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toContain(
    'Copyright (c) 2026 DeepLethe',
  );
});

// Every source file of the site, outside dependencies and build output.
function sourceFiles(dir: string): string[] {
  const skip = new Set(['node_modules', '.next', 'public', 'out']);
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return skip.has(entry.name) ? [] : sourceFiles(full);
    }
    return /\.(css|tsx?|jsx?|mjs|md)$/.test(entry.name) ? [full] : [];
  });
}

// Next.js loads a module's CSS on the pages that import the module. The
// docs and the landing pages must never load Solid Glass, whose :root, html
// and body rules are global.
test('only the hook module loads the dashboard stylesheet', () => {
  const importers = (name: string) =>
    sourceFiles(www)
      .filter((file) => !file.includes(`${path.sep}__tests__${path.sep}`))
      // Its own comments show how it is imported.
      .filter((file) => !file.endsWith('solid-glass.css'))
      .filter((file) =>
        new RegExp(`import\\s[^;]*['"][^'"]*${name}['"]`).test(
          fs.readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => path.relative(www, file));

  expect(importers('dashboard\\.css')).toEqual([
    path.join('lib', 'hooks', 'useSidekickGlass.ts'),
  ]);
  expect(importers('solid-glass\\.css')).toEqual([
    path.join('styles', 'dashboard.css'),
  ]);

  const dashboardCss = fs.readFileSync(
    path.join(www, 'styles/dashboard.css'),
    'utf8',
  );
  expect(dashboardCss).toContain("@import './solid-glass/solid-glass.css';");
  for (const file of [
    'pages/_app.tsx',
    'app/layout.tsx',
    'styles/globals.css',
    'styles/docs/tailwind.css',
  ]) {
    const text = fs.readFileSync(path.join(www, file), 'utf8');
    expect(text, file).not.toMatch(/dashboard\.css|solid-glass\.css/);
  }
});
