// SidekickDB: a PostCSS plugin that makes the components' stylesheet work
// inside StyleMe's shadow root as well as in a document. It runs on the
// compiled CSS, so the vendored Solid Glass file stays unmodified.
//
// - Inside a shadow root `:root`, `html` and `body` match nothing, and Solid
//   Glass puts its colour tokens, font and page background there. A rule for
//   `:root` or `html` also gets `:host`, the shadow root's `html`. A rule for
//   `body` also gets `[data-sidekick-body]`, the container div StyleMe
//   renders into: it carries the `dark` class, so the page background and
//   text colour follow the theme as `body` does under `html.dark`, and the
//   host element itself paints nothing. In a document stylesheet neither
//   selector matches anything, so the page is unchanged.
// - Tailwind registers its `--tw-*` properties with @property, which Chrome
//   ignores inside a shadow root, so borders, shadows and rings resolve to
//   nothing there. Tailwind's own fallback, `@layer properties { @supports
//   (...) { *, ::before, ... { --tw-*: initial } } }`, gives the same initial
//   values; the plugin drops the `@supports` around it so it always applies.
const SHADOW_SELECTORS = {
  ':root': ':host',
  html: ':host',
  body: '[data-sidekick-body]',
};

export default function shadowHost() {
  return {
    postcssPlugin: 'sidekick-shadow-host',
    Rule(rule) {
      const selectors = rule.selectors;
      const added = new Set();
      for (const selector of selectors) {
        const target = SHADOW_SELECTORS[selector.trim()];
        if (target && !selectors.includes(target)) added.add(target);
      }
      if (added.size > 0) rule.selectors = [...selectors, ...added];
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
