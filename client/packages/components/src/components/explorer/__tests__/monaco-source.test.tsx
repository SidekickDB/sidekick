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
// tests run in order and each path a test sets differs from the one before.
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
  vi.stubGlobal('document', { baseURI: href });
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

test('a blank or invalid monacoPath configures nothing and does not throw', () => {
  inBrowser('https://app.example.test/admin');
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  renderExplorer('   ');
  expect(loader.config).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  renderExplorer('http://');
  expect(loader.config).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(1);
  error.mockRestore();
});

test('a monacoPath that is not http(s) configures nothing and is logged', () => {
  inBrowser('https://app.example.test/admin');
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const values = [
    'javascript:alert(1)//',
    ' JavaScript:alert(1) ',
    'data:text/javascript,alert(1)//',
    'blob:https://app.example.test/0b1c2d3e',
    'file:///srv/monaco/vs',
  ];
  for (const value of values) renderExplorer(value);
  expect(loader.config).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(values.length);
  expect(error.mock.calls.map((c) => c[0])).toEqual(
    values.map(
      (v) => `Explorer: monacoPath is not an http(s) URL: ${v.trim()}`,
    ),
  );

  // A protocol-relative value takes the page's scheme: an http(s) page
  // accepts it, a file: page does not.
  inBrowser('file:///srv/app/index.html');
  renderExplorer('//static.example.test/monaco/vs');
  expect(loader.config).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledTimes(values.length + 1);
  error.mockRestore();
});

test('a protocol-relative monacoPath takes the page scheme', () => {
  inBrowser('https://app.example.test/admin');
  renderExplorer('//static.example.test/monaco/vs/');
  expect(loader.config).toHaveBeenCalledWith({
    paths: { vs: 'https://static.example.test/monaco/vs' },
  });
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

test('monacoPath loses its query and hash and resolves against the base URL', () => {
  vi.stubGlobal('window', {
    location: { href: 'https://app.example.test/a/b' },
  });
  vi.stubGlobal('document', { baseURI: 'https://app.example.test/static/' });
  renderExplorer(' monaco/vs/?v=1#x ');
  expect(loader.config).toHaveBeenCalledWith({
    paths: { vs: 'https://app.example.test/static/monaco/vs' },
  });
});
