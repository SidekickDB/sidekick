'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import * as Babel from '@babel/standalone';
import React from 'react';
import { id as sidekickId, i, init } from '@sidekickdb/react';
import { db } from '@/lib/db';
import { UIMessage } from 'ai';
import {
  getLatestAssistantCode,
  sanitizeForExecution,
  stripMarkdownFences,
} from '@/lib/codeUtils';
import { toast } from 'sonner';

export default function PreviewSubdomainPage({
  params,
}: {
  params: Promise<{ subdomain: string }>;
}) {
  const { subdomain: chatId } = use(params);
  const [error, setError] = useState<string | null>(null);
  const [tailwindLoaded, setTailwindLoaded] = useState(false);

  const { data } = db.useSuspenseQuery({
    chats: {
      $: { where: { id: chatId } },
      messages: {
        $: {
          where: { role: 'assistant' },
        },
      },
      previewApp: {},
    },
  });

  const app = data?.chats[0]?.previewApp;

  const codeMessage = data?.chats[0]?.messages?.[0];

  // SidekickDB: at most one refresh per chat per page load (Strict Mode runs
  // the effect twice), and a refused one shows the server's message.
  const refreshedChatId = useRef<string | null>(null);

  useEffect(() => {
    const refreshThreshold = Date.now() + 1000 * 60 * 60 * 24;
    if (refreshedChatId.current === chatId) return;
    if (!app || new Date(app.expiresAt).getTime() < refreshThreshold) {
      refreshedChatId.current = chatId;
      fetch('/api/refresh-app', {
        method: 'POST',
        body: JSON.stringify({ chatId }),
        headers: { 'Content-Type': 'application/json' },
      })
        .then(async (res) => {
          if (res.ok) return;
          const body = await res.json().catch(() => ({}));
          setError(
            body.error ?? `Could not create a preview app (${res.status}).`,
          );
        })
        .catch(() =>
          setError('Could not reach the server to create a preview app.'),
        );
    }
  }, [app, chatId]);

  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4';
    script.onload = () => setTailwindLoaded(true);
    script.onerror = () => {
      toast.error('Failed to load Tailwind CSS from CDN');
      setTailwindLoaded(true);
    };
    document.head.appendChild(script);
    return () => {
      if (script.parentNode) script.parentNode.removeChild(script);
    };
  }, []);

  // SidekickDB: the component is derived from the code during render, not
  // set from an effect (react-hooks/set-state-in-effect). An evaluation error
  // replaces the refresh error, and a component that evaluates hides it.
  const preview = useMemo((): {
    Component?: React.ComponentType;
    error?: string;
  } | null => {
    if (!codeMessage || !tailwindLoaded) return null;

    const appId = app?.appId;

    if (!appId) {
      return null;
    }

    try {
      const rawCode = getLatestAssistantCode([codeMessage] as UIMessage[]);
      const cleanCode = sanitizeForExecution(stripMarkdownFences(rawCode));

      const transformedCode = Babel.transform(cleanCode, {
        presets: ['react', 'typescript'],
        plugins: [['transform-modules-commonjs', { strict: false }]],
        filename: 'app.tsx',
        sourceType: 'module',
      }).code;

      if (!transformedCode) throw new Error('Failed to transform code');

      // SidekickDB: the generated code calls init without a server URL, and
      // there is no default server; its init, imported or not, gets this app's.
      const apiURI = JSON.stringify(process.env.NEXT_PUBLIC_SIDEKICK_API_URI);
      const evalBody = `
        const exports = {};
        const module = { exports };
        const initWithoutServer = init;
        init = (config) => initWithoutServer({ apiURI: ${apiURI}, ...config });

        const require = function(name) {
          const modules = {
            'react': React,
            '@sidekickdb/react': { id, i, init, InstaQLEntity: {} }
          };

          if (modules[name]) return modules[name];
          throw new Error('Module not found: ' + name);
        };

        ${transformedCode}

        return module.exports.default || module.exports || exports.default || exports.App || App;
      `;

      const evalFunc = new Function(
        'React',
        'sidekickAppId',
        'id',
        'i',
        'init',
        evalBody,
      );
      const AppComponent = evalFunc(React, appId || '', sidekickId, i, init);

      if (typeof AppComponent !== 'function') {
        throw new Error('Code did not export a valid React component');
      }

      return { Component: AppComponent };
    } catch (err) {
      console.error('Preview evaluation error:', err);
      return {
        error:
          err instanceof Error
            ? err.message
            : 'Failed to evaluate application.',
      };
    }
  }, [app?.appId, codeMessage, tailwindLoaded]);

  const Component = preview?.Component;
  const shownError = preview?.error ?? (Component ? null : error);

  if (shownError) {
    return (
      <div className="relative z-[1000] h-screen overflow-auto bg-white p-8 font-sans">
        <h1 className="mb-2 text-xl font-bold text-red-600">Preview Error</h1>
        <pre className="overflow-auto rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {shownError}
        </pre>
      </div>
    );
  }

  if (!Component)
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-white">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-gray-200 border-t-gray-600" />
        <p className="text-sm text-gray-500">
          {codeMessage ? 'Loading preview...' : 'Generating code...'}
        </p>
      </div>
    );

  return (
    <div className="h-screen w-screen bg-white">
      <Component />
    </div>
  );
}
