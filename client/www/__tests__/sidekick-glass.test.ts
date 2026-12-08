// SidekickDB: the dashboard's style. Solid Glass's own stylesheet
// (styles/solid-glass/solid-glass.css, unmodified) is loaded only through
// styles/dashboard.css, which only the hook module imports. The bridge rules
// in styles/sidekick-glass.css are imported by globals.css, which the docs and
// every other page share: they must reach only the dashboard, which carries
// `.sidekick-glass` on <html> (lib/hooks/useSidekickGlass.ts).
import crypto from 'crypto';
import { selectAll } from 'css-select';
import { Document, Element } from 'domhandler';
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
// The bridge's shadow on roles must not win over it, nor frame what is inside
// such a popup a second time. The rule's own selector is run against the
// markup each library renders.
test('the edge finish reaches Radix and Headless UI panes, not shadcn/ui popups', () => {
  const rules = selectors(css).filter((s) => s.includes("[role='menu']"));
  expect(rules).toHaveLength(1);
  const selector = rules[0].replace(/\s+/g, ' ');

  const el = (
    name: string,
    attribs: Record<string, string>,
    children: Element[] = [],
  ) => {
    const node = new Element(name, attribs, children);
    for (const child of children) child.parent = node;
    return node;
  };
  const body = el('body', {}, [
    // Base UI select: a presentation popup on bg-popover, a listbox inside.
    el(
      'div',
      { id: 'select-popup', class: 'bg-popover', role: 'presentation' },
      [el('div', { id: 'select-list', role: 'listbox' })],
    ),
    // Base UI menu and dialog popups.
    el('div', { id: 'base-menu', class: 'bg-popover', role: 'menu' }),
    el('div', { id: 'base-dialog', class: 'bg-popover', role: 'dialog' }, [
      el('div', { id: 'base-dialog-list', role: 'listbox' }),
    ]),
    // Radix: a menu in its popper wrapper, and the components package's
    // dialog, which carries a data-slot of its own.
    el('div', { 'data-radix-popper-content-wrapper': '' }, [
      el('div', { id: 'radix-menu', role: 'menu' }),
    ]),
    el('div', {
      id: 'radix-dialog',
      role: 'dialog',
      'data-slot': 'dialog-content',
    }),
    // Headless UI listbox options.
    el('ul', { id: 'headless-listbox', role: 'listbox' }),
    // The code editor's suggestion list.
    el('div', { class: 'monaco-editor' }, [
      el('div', { id: 'monaco-list', role: 'listbox' }),
    ]),
  ]);
  const html = el('html', { class: 'sidekick-glass' }, [body]);
  const doc = new Document([html]);
  html.parent = doc;

  const matched = selectAll(selector, [html]).map((e) => e.attribs.id);
  expect(matched.sort()).toEqual([
    'headless-listbox',
    'radix-dialog',
    'radix-menu',
  ]);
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

// The files a file imports by relative or `@/` path (CSS `@import`
// included). Package imports are left out: no package imports the
// dashboard's files.
function importsOf(file: string): string[] {
  if (!/\.(css|tsx?|jsx?|mjs)$/.test(file)) return [];
  const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.css'];
  const resolve = (spec: string) => {
    let base: string;
    if (spec.startsWith('@/')) base = path.join(www, spec.slice(2));
    else if (spec.startsWith('.'))
      base = path.resolve(path.dirname(file), spec);
    else return null;
    for (const candidate of [
      ...extensions.map((ext) => base + ext),
      ...extensions.slice(1).map((ext) => path.join(base, 'index' + ext)),
    ]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    return null;
  };
  const specifiers =
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*|@import\s+)['"]([^'"]+)['"]/g;
  return [...fs.readFileSync(file, 'utf8').matchAll(specifiers)]
    .map((match) => resolve(match[1]))
    .filter((target): target is string => target !== null);
}

// Every file the entries reach, through any number of imports.
function reachable(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...importsOf(file));
  }
  return seen;
}

// Every file under a directory.
function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

// Next.js loads a module's CSS on the pages whose import graph reaches the
// module. The docs and the landing pages (the App Router) and the shared
// Pages Router entry files must never reach Solid Glass, whose :root, html
// and body rules are global.
test('the shared entries and the App Router never reach the dashboard stylesheet', () => {
  const appRoutes = filesUnder(path.join(www, 'app')).filter((file) =>
    /\/(page|layout|template|loading|error|not-found|default|route|opengraph-image)\.(tsx?|jsx?)$/.test(
      file,
    ),
  );
  expect(appRoutes.length).toBeGreaterThan(5);
  const entries = [
    path.join(www, 'pages/_app.tsx'),
    path.join(www, 'pages/_document.tsx'),
    ...appRoutes,
  ].filter((file) => fs.existsSync(file));
  const reached = reachable(entries);
  // The walk does follow imports: the docs reach globals.css through the layout.
  expect(reached).toContain(path.join(www, 'styles/globals.css'));
  for (const target of [
    'styles/dashboard.css',
    'styles/solid-glass/solid-glass.css',
    'lib/hooks/useSidekickGlass.ts',
  ]) {
    expect(reached, target).not.toContain(path.join(www, target));
  }
});

// _app.tsx is in every Pages Router page's bundle, so the dashboard's
// controls (and Base UI with them) must not be reachable from it.
test('the shared Pages Router entries never reach the dashboard controls', () => {
  const reached = reachable([
    path.join(www, 'pages/_app.tsx'),
    path.join(www, 'pages/_document.tsx'),
  ]);
  // The walk does follow imports: _app's fallback page uses the old Button.
  expect(reached).toContain(path.join(www, 'components/ui.tsx'));
  for (const target of [
    // Dashboard layouts mount it, not _app.
    'components/dash/BackupDownloadDialog.tsx',
    'components/dash/ui/index.ts',
    'components/dash/ui/button.tsx',
    'components/dash/ui/copyable.tsx',
    'components/dash/ui/fields.tsx',
    'components/dash/ui/overlays.tsx',
    'components/dash/ui/tabs.tsx',
    'components/dash/DarkModeToggle.tsx',
  ]) {
    expect(reached, target).not.toContain(path.join(www, target));
  }
  expect(
    [...reached].filter((file) =>
      file.startsWith(path.join(www, 'components/shadcn/')),
    ),
  ).toEqual([]);
});

// Every source file of the site, outside dependencies, build output and tests.
function sourceFiles(dir: string): string[] {
  const skip = new Set(['node_modules', '.next', 'public', 'out', '__tests__']);
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return skip.has(entry.name) ? [] : sourceFiles(full);
    }
    return /\.(css|tsx?|jsx?|mjs)$/.test(entry.name) ? [full] : [];
  });
}

test('the dashboard pages reach it through the hook', () => {
  const reached = reachable([path.join(www, 'pages/dash/glass.tsx')]);
  expect(reached).toContain(path.join(www, 'lib/hooks/useSidekickGlass.ts'));
  expect(reached).toContain(path.join(www, 'styles/dashboard.css'));
  expect(reached).toContain(
    path.join(www, 'styles/solid-glass/solid-glass.css'),
  );

  // The hook module is the only way in, and dashboard.css the only way to
  // Solid Glass.
  const importersOf = (target: string) =>
    sourceFiles(www)
      .filter((file) => file !== path.join(www, target))
      .filter((file) => importsOf(file).includes(path.join(www, target)))
      .map((file) => path.relative(www, file));
  expect(importersOf('styles/dashboard.css')).toEqual([
    path.join('lib', 'hooks', 'useSidekickGlass.ts'),
  ]);
  expect(importersOf('styles/solid-glass/solid-glass.css')).toEqual([
    path.join('styles', 'dashboard.css'),
  ]);
});
