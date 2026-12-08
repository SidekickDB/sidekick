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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  loader.config.mockClear();
});

async function renderExplorer(monacoPath?: string) {
  const { Explorer } = await import('../index');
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

test('on the server the Explorer configures nothing', async () => {
  await renderExplorer('https://app.example.test/monaco/vs');
  expect(loader.config).not.toHaveBeenCalled();
});

test('without monacoPath the Explorer leaves the loader alone', async () => {
  inBrowser('https://app.example.test/admin');
  await renderExplorer();
  expect(loader.config).not.toHaveBeenCalled();
});

test('monacoPath reaches loader.config as an absolute URL', async () => {
  inBrowser('https://app.example.test/admin/data');
  await renderExplorer('/assets/monaco/vs/');
  expect(loader.config).toHaveBeenCalledTimes(1);
  expect(loader.config).toHaveBeenCalledWith({
    paths: { vs: 'https://app.example.test/assets/monaco/vs' },
  });

  // Rendering again with the same path configures nothing new.
  await renderExplorer('/assets/monaco/vs');
  expect(loader.config).toHaveBeenCalledTimes(1);

  // Another path replaces it: the loader is shared by the page, and the path
  // in effect when the first editor opens is the one Monaco loads from.
  await renderExplorer('https://static.example.test/monaco/vs');
  expect(loader.config).toHaveBeenCalledTimes(2);
  expect(loader.config).toHaveBeenLastCalledWith({
    paths: { vs: 'https://static.example.test/monaco/vs' },
  });
});
