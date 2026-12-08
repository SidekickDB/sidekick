// SidekickDB: what `monacoPath` does to @monaco-editor/react's real loader,
// which every editor on the page shares.
import { afterEach, expect, test, vi } from 'vitest';
import { loader, type Monaco } from '@monaco-editor/react';
import { configureMonacoSource } from '../monaco-source';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('monacoPath clears a Monaco instance the host gave the loader', () => {
  const hostMonaco = { editor: {} } as unknown as Monaco;
  loader.config({ monaco: hostMonaco });

  // Without monacoPath the host's instance stays.
  configureMonacoSource(undefined);
  expect(loader.__getMonacoInstance()).toBe(hostMonaco);

  // With it the loader keeps no instance, and would load Monaco from the
  // path: a host that bundles Monaco must not pass monacoPath.
  vi.stubGlobal('window', {
    location: { href: 'https://app.example.test/' },
  });
  vi.stubGlobal('document', { baseURI: 'https://app.example.test/' });
  configureMonacoSource('/monaco/vs');
  expect(loader.__getMonacoInstance()).toBeFalsy();
});
