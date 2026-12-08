// SidekickDB: where the Explorer's code editors load Monaco from.
//
// @monaco-editor/react has one loader per page, and `loader.config` is
// page-global. Without `monacoPath` the Explorer leaves the loader alone, so
// it loads Monaco from the loader's default CDN, or from wherever the host app
// configured it: a host that configures Monaco itself already wins.
//
// With `monacoPath`, the Explorer sets the loader's `vs` path (and only that:
// the loader merges it into the host's other settings). Monaco is
// loaded once per page, by the first editor that opens, with the path set at
// that moment: a later value (a changed prop, or a second Explorer with
// another path) changes nothing once Monaco has loaded.
import { loader } from '@monaco-editor/react';

let configured: string | undefined;

// Called while the Explorer renders, not in an effect: the effects of its
// children, which start loading Monaco, run before the Explorer's own.
export function configureMonacoSource(monacoPath: string | undefined) {
  // On the server there is no loader to configure.
  if (!monacoPath || typeof window === 'undefined') return;
  // An absolute URL without a trailing slash: the loader appends
  // `/loader.js`, and Monaco's workers start from a blob: URL, where a
  // relative path cannot be resolved.
  const vs = new URL(monacoPath, window.location.href)
    .toString()
    .replace(/\/+$/, '');
  if (vs === configured) return;
  configured = vs;
  loader.config({ paths: { vs } });
}
