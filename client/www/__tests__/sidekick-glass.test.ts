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
      expect(part.trim(), selector).toMatch(/^\.sidekick-glass(?![\w-])/);
    }
  }
});

// A media query adds no specificity, so a token that `.sidekick-glass.dark`
// sets outside the query must be set again for `.sidekick-glass.dark` inside
// it, or dark keeps the value the query was meant to replace.
test('reduced transparency turns the blur off in light and in dark', () => {
  const start = css.indexOf('@media (prefers-reduced-transparency: reduce)');
  expect(start).toBeGreaterThan(-1);
  const block = css.slice(start);
  const rule = (selector: string) => {
    const match = block.match(
      new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`),
    );
    return match?.[1] ?? '';
  };
  expect(rule('.sidekick-glass')).toContain('--glass-blur: none');
  expect(rule('.sidekick-glass.dark')).toContain('--glass-blur: none');
  for (const pane of ['--panel', '--card', '--popover']) {
    for (const selector of ['.sidekick-glass', '.sidekick-glass.dark']) {
      const value = rule(selector).match(new RegExp(`${pane}:([^;]*);`))?.[1];
      expect(value, `${selector} ${pane}`).toBeDefined();
      expect(value, `${selector} ${pane}`).not.toContain('/');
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
