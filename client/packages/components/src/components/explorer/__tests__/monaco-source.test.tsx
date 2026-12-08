// SidekickDB: the Explorer's `monacoPath` prop sets where the code editors
// load Monaco from, and without it the Explorer leaves Monaco's loader alone.
import { afterEach, expect, test, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const loader = vi.hoisted(() => ({ config: vi.fn() }));
vi.mock('@monaco-editor/react', () => ({ loader }));
// The parts that would connect to a server.
vi.mock('@lib/hooks/useStableDB', () => ({ useStableDB: () => ({}) }));
vi.mock('@lib/hooks/explorer', () => ({
  useSchemaQuery: () => ({ namespaces: [] }),
}));
vi.mock('../explorer-layout', () => ({ ExplorerLayout: () => null }));

// Imported once, before the tests: a fresh import per test took longer than
// a test's timeout on CI. The module keeps the last path it set, so the
// tests run in order and only the last one sets paths.
import { Explorer } from '../index';

afterEach(() => {
  vi.unstubAllGlobals();
  loader.config.mockClear();
});

function renderExplorer(monacoPath?: string) {
  renderToStaticMarkup(
    <Explorer
      apiURI="https://sidekick.example.test"
      appId="app"
      adminToken="token"
      monacoPath={monacoPath}
    />,
  );
}

function inBrowser(href: string) {
  vi.stubGlobal('window', { location: { href } });
}

test('on the server the Explorer configures nothing', () => {
  renderExplorer('https://app.example.test/monaco/vs');
  expect(loader.config).not.toHaveBeenCalled();
});

test('without monacoPath the Explorer leaves the loader alone', () => {
  inBrowser('https://app.example.test/admin');
  renderExplorer();
  expect(loader.config).not.toHaveBeenCalled();
});

test('monacoPath reaches loader.config as an absolute URL', () => {
  inBrowser('https://app.example.test/admin/data');
  renderExplorer('/assets/monaco/vs/');
  expect(loader.config).toHaveBeenCalledTimes(1);
  expect(loader.config).toHaveBeenCalledWith({
    paths: { vs: 'https://app.example.test/assets/monaco/vs' },
  });

  // Rendering again with the same path configures nothing new.
  renderExplorer('/assets/monaco/vs');
  expect(loader.config).toHaveBeenCalledTimes(1);

  // Another path replaces it: the loader is shared by the page, and the path
  // in effect when the first editor opens is the one Monaco loads from.
  renderExplorer('https://static.example.test/monaco/vs');
  expect(loader.config).toHaveBeenCalledTimes(2);
  expect(loader.config).toHaveBeenLastCalledWith({
    paths: { vs: 'https://static.example.test/monaco/vs' },
  });
});
