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
  expect(all.length).toBeGreaterThan(5);
  for (const selector of all) {
    for (const part of topLevelParts(selector)) {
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
  // The block is the last thing in the file, so nothing after it can win.
  expect(block.trimEnd().endsWith('}')).toBe(true);
  expect(block.match(/@media/g)).toHaveLength(1);
  expect(css.lastIndexOf('--glass-blur: blur')).toBeLessThan(start);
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

// A component picks its text colour for its own face. A rule here that
// repainted the face of a menu or a tooltip would leave some text unreadable.
test('no rule repaints a face or a border', () => {
  // Properties, not the custom properties that happen to end the same way.
  expect(css).not.toMatch(/(?<![-\w])background(-color)?\s*:/);
  expect(css).not.toMatch(/(?<![-\w])border(-[a-z-]+)?\s*:/);
  expect(css).not.toMatch(/(?<![-\w])color\s*:/);
});

test('the file has no at-rule that reaches outside the scope', () => {
  const atRules = css.match(/@[a-z-]+/g) ?? [];
  expect(new Set(atRules)).toEqual(new Set(['@media']));
});

test('globals.css imports it, and the hook adds and removes the class', () => {
  const globals = fs.readFileSync(path.join(www, 'styles/globals.css'), 'utf8');
  expect(globals).toContain("@import './sidekick-glass.css';");

  const hook = fs.readFileSync(
    path.join(www, 'lib/hooks/useSidekickGlass.ts'),
    'utf8',
  );
  expect(hook).toContain("classList.add('sidekick-glass')");
  expect(hook).toContain("classList.remove('sidekick-glass')");
});

test('the dashboard layout and the devtool call the hook', () => {
  for (const file of [
    'components/dash/MainDashLayout.tsx',
    'pages/_devtool/index.tsx',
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
