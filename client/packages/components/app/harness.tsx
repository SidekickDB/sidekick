// SidekickDB: a page with no backend that renders the vendored shadcn/ui
// components on the package's stylesheet, in the document or in StyleMe's
// shadow root, light or dark: /harness.html?dom=shadow&theme=dark with
// `pnpm dev:demo`.
import { createRoot } from 'react-dom/client';
import { StyleMe } from '../src/components/StyleMe';
import { HarnessPanel } from './HarnessPanel';

const params = new URLSearchParams(location.search);
const shadow = params.get('dom') === 'shadow';
const dark = params.get('theme') === 'dark';

if (!shadow) {
  // In the document, as an app that imports @sidekickdb/components/style.css.
  import('../src/style.css');
  document.documentElement.classList.toggle('dark', dark);
}

createRoot(document.getElementById('root')!).render(
  shadow ? (
    <div id="panel-host" style={{ height: '100%' }}>
      <StyleMe darkMode={dark}>
        <HarnessPanel darkMode={dark} />
      </StyleMe>
    </div>
  ) : (
    <HarnessPanel darkMode={dark} />
  ),
);
