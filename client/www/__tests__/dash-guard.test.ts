// SidekickDB: the dashboard is on shadcn/ui's Base UI components and Solid
// Glass's colour tokens. No file of the dashboard goes back to the old
// controls, Heroicons or Tailwind's grey scales, and no file outside the
// devtool to Tailwind's reds. There are no exceptions.
import fs from 'fs';
import path from 'path';
import { expect, test } from 'vitest';

const www = path.resolve(__dirname, '..');

const dashboardDirs = [
  'components/dash',
  'components/admin',
  'pages/dash',
  'pages/_devtool',
  'pages/platform',
];

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|jsx?|mjs)$/.test(entry.name) ? [full] : [];
  });
}

const files = dashboardDirs.flatMap((dir) => sourceFiles(path.join(www, dir)));

// Every module a file imports, re-exports, requires or imports dynamically.
// A relative path is written as its `@/` path, so `../ui` counts as
// `@/components/ui`.
function specifiers(file: string): string[] {
  const pattern =
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)['"]([^'"]+)['"]/g;
  return [...fs.readFileSync(file, 'utf8').matchAll(pattern)].map((match) => {
    const spec = match[1];
    if (!spec.startsWith('.')) return spec;
    const target = path.relative(www, path.resolve(path.dirname(file), spec));
    return (
      '@/' +
      target
        .split(path.sep)
        .join('/')
        .replace(/\.[jt]sx?$/, '')
    );
  });
}

const forbiddenImports: [RegExp, string][] = [
  [/^@radix-ui\//, 'Radix'],
  [/^@headlessui\//, 'Headless UI'],
  [/^@heroicons\/react(\/|$)/, 'Heroicons'],
  [/^@\/components\/ui$/, 'the old controls'],
  [/^@\/components\/DropdownMenu$/, 'the old menu'],
  [/^@\/components\/components\/ui(\/|$)/, 'the inherited Radix components'],
  [/^@\/components\/dash\/ui\/legacy$/, 'the removed legacy module'],
];

// A colour class of the given scales, with any variant in front and any
// side of a border.
function colourClass(scales: string) {
  return new RegExp(
    `(?<![\\w-])(?:bg|text|border(?:-[xytrblse])?|ring|divide(?:-[xy])?|outline|fill|stroke|placeholder|decoration|from|via|to|shadow|caret|accent)-(?:${scales})-\\d{2,3}(?![\\w-])`,
  );
}

// Grey, neutral or slate (zinc and stone too).
const greyClass = colourClass('gray|neutral|slate|zinc|stone');

// Tailwind's red, which upstream writes for errors and destructive actions:
// on the dashboard's screens that is the `destructive` token, which
// styles/dashboard.css makes readable in both themes. The devtool was not
// moved onto the token and keeps upstream's reds. Rose is another scale: the
// sandbox's failure frames and the code blocks' syntax colours use it.
const redClass = colourClass('red');
const devtoolDir = path.join(www, 'pages/_devtool');

test('the walk finds the dashboard files', () => {
  expect(files).toContain(path.join(www, 'components/dash/ui/copyable.tsx'));
  expect(files).toContain(path.join(www, 'pages/dash/index.tsx'));
  expect(files.length).toBeGreaterThan(50);
});

test('no dashboard file imports the old controls, Radix, Headless UI or Heroicons', () => {
  const found: string[] = [];
  for (const file of files) {
    for (const spec of specifiers(file)) {
      for (const [pattern, name] of forbiddenImports) {
        if (pattern.test(spec)) {
          found.push(`${path.relative(www, file)}: ${spec} (${name})`);
        }
      }
    }
  }
  expect(found).toEqual([]);
});

function matches(files: string[], pattern: RegExp): string[] {
  const found: string[] = [];
  for (const file of files) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        const match = line.match(pattern);
        if (match) {
          found.push(`${path.relative(www, file)}:${index + 1}: ${match[0]}`);
        }
      });
  }
  return found;
}

test('no dashboard file uses a grey colour class', () => {
  expect(matches(files, greyClass)).toEqual([]);
});

test('no dashboard file outside the devtool uses a red colour class', () => {
  const screens = files.filter(
    (file) => !file.startsWith(devtoolDir + path.sep),
  );
  expect(screens.length).toBeLessThan(files.length);
  expect(matches(screens, redClass)).toEqual([]);
});
