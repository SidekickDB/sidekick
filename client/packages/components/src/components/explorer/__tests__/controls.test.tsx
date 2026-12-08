// SidekickDB: the Explorer's controls come from ./controls (Base UI
// shadcn/ui components), not from Radix, Headless UI or the old controls in
// ../ui, which stay for the pages that still use them.
import fs from 'fs';
import path from 'path';
import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button, Checkbox, Select, TextInput } from '../controls';

const explorerDir = path.resolve(__dirname, '..');

// What the Explorer may still take from ../ui: helpers and custom parts that
// are not controls.
const allowedFromUi = new Set([
  'cn',
  'Fence',
  'CodeEditor',
  'Content',
  'Divider',
  'ActionForm',
]);

function explorerSources() {
  return fs
    .readdirSync(explorerDir)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({
      file: f,
      text: fs.readFileSync(path.join(explorerDir, f), 'utf8'),
    }));
}

function imports(text: string) {
  const found: { specifier: string; names: string[] }[] = [];
  const re =
    /\b(?:import|export)\s+(?:type\s+)?([\s\S]*?)\s*from\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[2]) {
      const clause = m[1];
      const braces = clause.match(/\{([\s\S]*)\}/);
      const names = braces
        ? braces[1]
            .split(',')
            .map((n) => n.replace(/^\s*type\s+/, '').split(/\s+as\s+/)[0])
            .map((n) => n.trim())
            .filter(Boolean)
        : [];
      // A default or namespace import takes everything.
      if (!braces || /^\s*[\w*]/.test(clause.replace(/\{[\s\S]*\}/, ''))) {
        names.push('*');
      }
      found.push({ specifier: m[2], names });
    } else {
      found.push({ specifier: (m[3] ?? m[4])!, names: ['*'] });
    }
  }
  return found;
}

const isOldControls = (specifier: string) =>
  /^(\.\.\/|@lib\/components\/)(ui|select)$/.test(specifier);

test('the guard reads every kind of import', () => {
  expect(
    imports(`import { a, type B, c as d } from '../ui';
import * as T from '@radix-ui/react-tooltip';
import X, { y } from "@headlessui/react";
export { Z } from '@lib/components/select';
const m = import('../ui');
import '@radix-ui/themes/styles.css';`),
  ).toEqual([
    { specifier: '../ui', names: ['a', 'B', 'c'] },
    { specifier: '@radix-ui/react-tooltip', names: ['*'] },
    { specifier: '@headlessui/react', names: ['y', '*'] },
    { specifier: '@lib/components/select', names: ['Z'] },
    { specifier: '../ui', names: ['*'] },
    { specifier: '@radix-ui/themes/styles.css', names: ['*'] },
  ]);
});

test('Explorer files import no Radix, no Headless UI and no old controls', () => {
  const sources = explorerSources();
  expect(sources.map((s) => s.file)).toContain('inner-explorer.tsx');

  const offending: string[] = [];
  for (const { file, text } of sources) {
    for (const { specifier, names } of imports(text)) {
      if (/^@(radix-ui|headlessui)\//.test(specifier)) {
        offending.push(`${file}: ${specifier}`);
      } else if (isOldControls(specifier)) {
        for (const name of names) {
          if (!allowedFromUi.has(name)) {
            offending.push(`${file}: ${name} from ${specifier}`);
          }
        }
      }
    }
  }
  expect(offending).toEqual([]);
});

test('Button carries no data-variant, so callers can colour it', () => {
  const html = renderToStaticMarkup(
    <Button variant="secondary" className="bg-transparent">
      Save
    </Button>,
  );
  expect(html).toMatch(/^<button[^>]*data-slot="button"/);
  expect(html).not.toContain('data-variant');
  expect(html).toContain('bg-transparent');

  const link = renderToStaticMarkup(
    <Button type="link-new" href="https://example.com/a?b=1&c=2">
      Docs
    </Button>,
  );
  expect(link).toMatch(/^<a /);
  expect(link).not.toContain('role=');
  expect(link).toContain('href="https://example.com/a?b=1&amp;c=2"');
  expect(link).toContain('rel="noopener noreferrer"');

  const loading = renderToStaticMarkup(<Button loading>Saving</Button>);
  expect(loading).toContain('disabled=""');
  expect(loading).toContain('aria-busy="true"');
});

test('a sensitive TextInput keeps its protections over the caller props', () => {
  const html = renderToStaticMarkup(
    <TextInput
      type="sensitive"
      value="secret"
      onChange={() => {}}
      autoComplete="on"
      spellCheck
      style={{ color: 'red' }}
    />,
  );
  expect(html).toContain('type="text"');
  expect(html).toContain('autoComplete="off"');
  expect(html).toContain('spellCheck="false"');
  expect(html).toContain('-webkit-text-security:disc');
  expect(html).toContain('color:red');
  expect(html).toContain('data-lpignore="true"');
});

test('a Select with boolean values shows the chosen label', () => {
  const options = [
    { label: 'Enabled', value: true },
    { label: 'Disabled', value: false },
  ];
  const html = (value?: boolean) =>
    renderToStaticMarkup(
      <Select
        value={value}
        options={options}
        onChange={() => {}}
        emptyLabel="Pick one"
      />,
    );
  expect(html(false)).toContain('>Disabled<');
  expect(html(true)).toContain('>Enabled<');
  expect(html(undefined)).toContain('Pick one');
});

test('Checkbox renders the stock checkbox with its state', () => {
  const html = renderToStaticMarkup(
    <Checkbox checked onChange={() => {}} label="Ok" />,
  );
  expect(html).toContain('data-slot="checkbox"');
  expect(html).toContain('data-checked');
});
