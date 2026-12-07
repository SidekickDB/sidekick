// SidekickDB: the package's copies of Solid Glass and the shadcn/ui
// components are the same files as the dashboard's (client/www), so the two
// cannot drift apart.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { expect, test } from 'vitest';

const pkg = path.resolve(__dirname, '../..');
const www = path.resolve(pkg, '../../www');

test('the vendored Solid Glass stylesheet is the registry file, unmodified', () => {
  const dir = path.join(pkg, 'src/styles/solid-glass');
  const file = fs.readFileSync(path.join(dir, 'solid-glass.css'));
  expect(crypto.createHash('sha256').update(file).digest('hex')).toBe(
    'c3c9e4e739f2b3f991d2412c07970f53df4a54f9d416ec3e8e1c0d5261e84bc3',
  );
  expect(fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toContain(
    'Copyright (c) 2026 DeepLethe',
  );
});

test("Solid Glass is byte for byte the dashboard's copy", () => {
  for (const name of ['solid-glass.css', 'LICENSE']) {
    expect(
      fs
        .readFileSync(path.join(pkg, 'src/styles/solid-glass', name))
        .equals(fs.readFileSync(path.join(www, 'styles/solid-glass', name))),
      name,
    ).toBe(true);
  }
});

const ours = path.join(pkg, 'src/components/shadcn/ui');
const theirs = path.join(www, 'components/shadcn/ui');

// The components that portal take their container from StyleMe.
const portalling = [
  'combobox.tsx',
  'dialog.tsx',
  'dropdown-menu.tsx',
  'popover.tsx',
  'select.tsx',
  'tooltip.tsx',
];

const patchImport =
  "\nimport { usePortalContainer } from '../../shadow-root';\n";
const patchProp = ' container={usePortalContainer()}';

// The package's file as the dashboard writes it: sibling imports by the
// dashboard's alias, and without the portal container.
function asDashboardFile(text: string) {
  return text
    .replace(patchImport, '')
    .replace(patchProp, '')
    .replace(/from '\.\/([a-z-]+)'/g, "from '@/components/shadcn/ui/$1'");
}

// Components the dashboard does not have yet (combobox, input-group, toggle,
// toggle-group) are copies of the shadcn/ui registry's base-nova files,
// formatted, with the same changes as the others. Each is compared once the
// dashboard has it too.
test('the components are the dashboard copies, plus the portal container', () => {
  let compared = 0;
  const files = fs.readdirSync(ours).filter((f) => f.endsWith('.tsx'));
  expect(files.length).toBeGreaterThan(10);
  for (const name of files) {
    const text = fs.readFileSync(path.join(ours, name), 'utf8');
    const patched = portalling.includes(name);
    expect(text.split(patchImport).length - 1, name).toBe(patched ? 1 : 0);
    expect(text.split(patchProp).length - 1, name).toBe(patched ? 1 : 0);
    expect(text, name).not.toContain("from '@/");

    const dashboardFile = path.join(theirs, name);
    if (!fs.existsSync(dashboardFile)) continue;
    expect(asDashboardFile(text), name).toBe(
      fs.readFileSync(dashboardFile, 'utf8'),
    );
    compared++;
  }
  expect(compared).toBeGreaterThanOrEqual(12);
  expect(
    fs
      .readFileSync(path.join(ours, 'LICENSE'))
      .equals(fs.readFileSync(path.join(theirs, 'LICENSE'))),
  ).toBe(true);
});
