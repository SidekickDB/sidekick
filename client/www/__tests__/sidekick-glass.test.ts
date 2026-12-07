// SidekickDB: styles/sidekick-glass.css is imported by globals.css, which the
// docs and every other page share. Its rules must reach only the dashboard,
// which carries `.sidekick-glass` on <html> (lib/hooks/useSidekickGlass.ts).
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

test('every rule is scoped to .sidekick-glass', () => {
  const all = selectors(css);
  expect(all.length).toBeGreaterThan(5);
  for (const selector of all) {
    for (const part of selector.split(/,(?![^(]*\))/)) {
      expect(part.trim(), selector).toMatch(/^\.sidekick-glass\b/);
    }
  }
});

test('the file has no at-rule that reaches outside the scope', () => {
  const atRules = css.match(/@[a-z-]+/g) ?? [];
  expect(new Set(atRules)).toEqual(new Set(['@media']));
});

test('globals.css imports it, and only the dashboard hook sets the class', () => {
  const globals = fs.readFileSync(path.join(www, 'styles/globals.css'), 'utf8');
  expect(globals).toContain("@import './sidekick-glass.css';");

  const hook = fs.readFileSync(
    path.join(www, 'lib/hooks/useSidekickGlass.ts'),
    'utf8',
  );
  expect(hook).toContain("classList.add('sidekick-glass')");
  expect(hook).toContain("classList.remove('sidekick-glass')");
});
