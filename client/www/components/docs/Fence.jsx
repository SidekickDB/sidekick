'use client';

import { Fragment, useContext, useEffect, useState } from 'react';
// SidekickDB: copy-to-clipboard instead of react-copy-to-clipboard, whose
// peer range ends at React 18.
import copy from 'copy-to-clipboard';
import { ClipboardDocumentIcon } from '@heroicons/react/24/outline';
import Highlight, { defaultProps, Prism } from 'prism-react-renderer';
import { SelectedAppContext } from '@/lib/SelectedAppContext';
import { rosePineDawnTheme } from '@/lib/rosePineDawnTheme';
import { config, isSelfHosted } from '@/lib/config';

// prism-react-renderer 1.x ships with a small set of languages built in.
// Hang its Prism off the global so additional language packs from `prismjs`
// can register against it.
if (typeof globalThis !== 'undefined' && !globalThis.Prism) {
  globalThis.Prism = Prism;
}

// Languages loaded lazily so they aren't pulled into the main bundle —
// webpack code-splits each dynamic import into its own chunk.
const lazyLanguages = {
  python: () => import('prismjs/components/prism-python'),
  ruby: () => import('prismjs/components/prism-ruby'),
  go: () => import('prismjs/components/prism-go'),
  rust: () => import('prismjs/components/prism-rust'),
  java: () => import('prismjs/components/prism-java'),
  csharp: () => import('prismjs/components/prism-csharp'),
  php: () => import('prismjs/components/prism-php'),
  elixir: () => import('prismjs/components/prism-elixir'),
  kotlin: () => import('prismjs/components/prism-kotlin'),
  swift: () => import('prismjs/components/prism-swift'),
};

const loadedLanguages = new Set();

function useLazyPrismLanguage(language) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!language || loadedLanguages.has(language)) return;
    const loader = lazyLanguages[language];
    if (!loader) return;
    loader().then(() => {
      loadedLanguages.add(language);
      bump((n) => n + 1);
    });
  }, [language]);
}

// SidekickDB: there is no default server, so samples carry an `__API_URI__`
// placeholder. A self-hosted dashboard fills in its own server URL; elsewhere
// the samples show a placeholder host and say to replace it. The URL is set
// after mount because the self-hosted one is only known at run time.
// `__DASH_URI__` works the same way: the docs are served by the dashboard, so
// a self-hosted dashboard fills in its own origin.
const placeholderApiURI = 'https://sidekick.example.com';
const placeholderDashURI = 'https://dash.sidekick.example.com';

function useDocsURIs() {
  const [uris, setURIs] = useState({
    apiURI: placeholderApiURI,
    dashURI: placeholderDashURI,
  });
  useEffect(() => {
    if (isSelfHosted) {
      setURIs({ apiURI: config.apiURI, dashURI: window.location.origin });
    }
  }, []);
  return uris;
}

function parseLineHighlights(lineHighlight) {
  if (!lineHighlight) {
    return new Set();
  }

  const highlights = new Set();
  const ranges = String(lineHighlight).split(',');

  for (const range of ranges) {
    const [startRaw, endRaw] = range.split('-').map((part) => part.trim());
    const start = Number.parseInt(startRaw, 10);
    if (!Number.isFinite(start)) {
      continue;
    }

    const end = endRaw ? Number.parseInt(endRaw, 10) : start;
    if (!Number.isFinite(end)) {
      continue;
    }

    const from = Math.min(start, end);
    const to = Math.max(start, end);
    for (let i = from; i <= to; i += 1) {
      highlights.add(i);
    }
  }

  return highlights;
}

export function Fence({ children, language, showCopy, lineHighlight }) {
  const [copyLabel, setCopyLabel] = useState('Copy');

  const app = useContext(SelectedAppContext);
  const { apiURI, dashURI } = useDocsURIs();
  const highlightedLines = parseLineHighlights(lineHighlight);
  useLazyPrismLanguage(language);

  const code = children
    .replaceAll('__API_URI__', apiURI)
    .replaceAll('__DASH_URI__', dashURI)
    .trimEnd()
    .replace(
      '// SidekickDB app',
      app
        ? `// ID for app: ${app.title}`
        : // SidekickDB: no hosted dashboard to link to.
          `// Get your APP_ID from your dashboard`,
    )
    .replace('__APP_ID__', app ? app.id : '__APP_ID__');

  // Prism doesn't have a svelte grammar, so highlight as html
  let lang = language;
  if (lang === 'svelte') lang = 'html';

  return (
    <Highlight
      {...defaultProps}
      code={code}
      language={lang}
      theme={rosePineDawnTheme}
    >
      {({ className, style, tokens, getLineProps, getTokenProps }) => (
        <div className="relative text-sm">
          <pre className={className} style={style}>
            {tokens.map((line, lineIndex) => {
              const isHighlighted = highlightedLines.has(lineIndex + 1);
              let lineTokens = line
                .filter((token) => !token.empty)
                .map((token, tokenIndex) => {
                  const { key, ...props } = getTokenProps({ token });
                  return <span key={key || tokenIndex} {...props} />;
                });

              if (lineTokens.length === 0) {
                lineTokens = [<span key="empty"> </span>];
              }

              const { key, ...lineProps } = getLineProps({
                line,
                key: lineIndex,
                className: isHighlighted ? 'highlighted' : undefined,
              });

              return (
                <div key={key} {...lineProps}>
                  {lineTokens}
                </div>
              );
            })}
          </pre>
          {apiURI === placeholderApiURI && children.includes('__API_URI__') && (
            <p className="mt-1 text-xs text-gray-500">
              Replace <code>{placeholderApiURI}</code> with your SidekickDB
              server's URL.
            </p>
          )}
          {dashURI === placeholderDashURI &&
            children.includes('__DASH_URI__') && (
              <p className="mt-1 text-xs text-gray-500">
                Replace <code>{placeholderDashURI}</code> with your SidekickDB
                dashboard's URL.
              </p>
            )}
          {showCopy && (
            <div className="absolute top-0 right-0 m-2">
              <button
                onClick={() => {
                  copy(code);
                  setCopyLabel('Copied!');
                  setTimeout(() => {
                    setCopyLabel('Copy');
                  }, 2500);
                }}
                className="flex items-center gap-x-1 bg-white px-2 py-1 text-xs font-semibold text-gray-900 shadow-xs ring-1 ring-gray-300 ring-inset hover:bg-gray-50"
              >
                <ClipboardDocumentIcon
                  className="-ml-0.5 h-4 w-4"
                  aria-hidden="true"
                />
                {copyLabel}
              </button>
            </div>
          )}
        </div>
      )}
    </Highlight>
  );
}

export function HasAppID({ children, elseChildren }) {
  const app = useContext(SelectedAppContext);

  if (app) {
    return <Fragment>{children}</Fragment>;
  } else {
    if (elseChildren) {
      return <Fragment>{elseChildren}</Fragment>;
    }
  }
}
