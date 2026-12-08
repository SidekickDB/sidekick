// SidekickDB: where the Explorer's code editors load Monaco from.
//
// @monaco-editor/react has one loader per page, and `loader.config` is
// page-global. Without `monacoPath` the Explorer leaves the loader alone, so
// it loads Monaco from the loader's default CDN, or from wherever the host app
// configured it: a host that configures Monaco itself already wins.
//
// With `monacoPath`, the Explorer calls `loader.config({ paths: { vs } })`.
// The loader merges `paths` into its configuration, but every `config` call
// also sets the Monaco instance a host passed with `loader.config({ monaco })`
// back to none, so a host that bundles Monaco must not pass `monacoPath`.
// Monaco is loaded once per page, by the first editor that opens, with the
// path set at that moment: a later value (a changed prop, or a second
// Explorer with another path) changes nothing once Monaco has loaded.
import { loader } from '@monaco-editor/react';

let configured: string | undefined;

// Called while the Explorer renders, not in an effect: the effects of its
// children, which start loading Monaco, run before the Explorer's own.
export function configureMonacoSource(monacoPath: string | undefined) {
  const path = monacoPath?.trim();
  // On the server there is no loader to configure.
  if (!path || typeof window === 'undefined') return;
  // An absolute folder URL: the loader appends `/loader.js`, so a query, a
  // hash or a trailing slash would break it, and Monaco's workers start from
  // a blob: URL, where a relative path cannot be resolved.
  let url: URL;
  try {
    url = new URL(path, document.baseURI);
  } catch (err) {
    // Runs during render: a bad value must not take down the host's page.
    console.error(`Explorer: monacoPath is not a valid URL: ${path}`, err);
    return;
  }
  // The loader turns the path into a script URL: only a web address, never
  // `javascript:`, `data:`, `blob:` or `file:`.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    console.error(`Explorer: monacoPath is not an http(s) URL: ${path}`);
    return;
  }
  url.search = '';
  url.hash = '';
  const vs = url.toString().replace(/\/+$/, '');
  if (vs === configured) return;
  configured = vs;
  loader.config({ paths: { vs } });
}
