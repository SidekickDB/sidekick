// SidekickDB: the dashboard's style. Solid Glass's own stylesheet
// (styles/solid-glass/solid-glass.css, unmodified) is loaded only through
// styles/dashboard.css, which only the hook module
// (lib/hooks/useSidekickGlass.ts) imports, so that only the dashboard's pages
// load it.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { expect, test } from 'vitest';

const www = path.resolve(__dirname, '..');

test('the hook module imports the stylesheet, and globals.css does not', () => {
  const hook = fs.readFileSync(
    path.join(www, 'lib/hooks/useSidekickGlass.ts'),
    'utf8',
  );
  expect(hook).toContain("import '@/styles/dashboard.css';");
  const globals = fs.readFileSync(path.join(www, 'styles/globals.css'), 'utf8');
  expect(globals).not.toMatch(/dashboard\.css|solid-glass/);
});

test('the dashboard pages call the hook', () => {
  for (const file of [
    'components/dash/MainDashLayout.tsx',
    'pages/_devtool/index.tsx',
    'pages/dash/oauth/callback.tsx',
    'pages/platform/oauth/start.tsx',
  ]) {
    const text = fs.readFileSync(path.join(www, file), 'utf8');
    expect(text, file).toMatch(/^\s*useSidekickGlass\(\);$/m);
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
  // The Markdoc docs pages take their components from these two.
  const markdoc = [
    path.join(www, 'markdoc/tags.js'),
    path.join(www, 'markdoc/nodes.js'),
  ];
  for (const file of markdoc) expect(fs.existsSync(file), file).toBe(true);
  const entries = [
    path.join(www, 'pages/_app.tsx'),
    path.join(www, 'pages/_document.tsx'),
    ...markdoc,
    ...appRoutes,
  ].filter((file) => fs.existsSync(file));
  const reached = reachable(entries);
  // The walk does follow imports: the docs reach globals.css through the
  // layout, and the docs' code blocks through Markdoc's nodes.
  expect(reached).toContain(path.join(www, 'styles/globals.css'));
  expect(reached).toContain(path.join(www, 'components/docs/Fence.jsx'));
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
    'components/dash/ui/code.tsx',
    'components/dash/ui/content.tsx',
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
  const reached = reachable([
    path.join(www, 'components/dash/MainDashLayout.tsx'),
  ]);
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
