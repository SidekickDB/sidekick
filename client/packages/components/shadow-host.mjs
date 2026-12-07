// SidekickDB: a PostCSS plugin that makes the components' stylesheet work
// inside StyleMe's shadow root as well as in a document. It runs on the
// compiled CSS, so the vendored Solid Glass file stays unmodified.
//
// - A rule whose selector list has `:root`, `html` or `body` also gets
//   `:host`: inside a shadow root those three match nothing, and Solid Glass
//   puts its colour tokens, font and background there. In a document
//   stylesheet `:host` matches nothing, so the page is unchanged.
// - Tailwind registers its `--tw-*` properties with @property, which Chrome
//   ignores inside a shadow root, so borders, shadows and rings resolve to
//   nothing there. Tailwind's own fallback, `@layer properties { @supports
//   (...) { *, ::before, ... { --tw-*: initial } } }`, gives the same initial
//   values; the plugin drops the `@supports` around it so it always applies.
const DOCUMENT_SELECTORS = new Set([':root', 'html', 'body']);

export default function shadowHost() {
  return {
    postcssPlugin: 'sidekick-shadow-host',
    Rule(rule) {
      const selectors = rule.selectors;
      if (selectors.includes(':host')) return;
      if (selectors.some((s) => DOCUMENT_SELECTORS.has(s.trim()))) {
        rule.selectors = [...selectors, ':host'];
      }
    },
    AtRule: {
      supports(atRule) {
        const parent = atRule.parent;
        if (
          parent?.type === 'atrule' &&
          parent.name === 'layer' &&
          parent.params === 'properties'
        ) {
          atRule.replaceWith(atRule.nodes);
        }
      },
    },
  };
}
shadowHost.postcss = true;
