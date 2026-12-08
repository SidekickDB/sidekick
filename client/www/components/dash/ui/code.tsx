'use client';

import * as React from 'react';
import { cn } from 'cn';
import copy from 'copy-to-clipboard';
import { DiffEditor, Editor, Monaco, OnMount } from '@monaco-editor/react';
import Highlight, { defaultProps, Language } from 'prism-react-renderer';
import { CopyIcon } from 'lucide-react';
import { Button } from './button';
import useLocalStorage from '@/lib/hooks/useLocalStorage';
import { useMonacoJSONSchema } from '@/lib/hooks/useMonacoJsonSchema';
import { parsePermsJSON } from '@/lib/parsePermsJSON';

// The code editors and the code sample of the components package, on Solid
// Glass's colour tokens instead of greys and hex colours. Monaco keeps its own
// `vs` and `vs-dark` themes.

export function FullscreenLoading() {
  return (
    <div className="animate-slow-pulse bg-muted flex w-full flex-1 flex-col" />
  );
}

export function CodeEditor(props: {
  value: string;
  darkMode: boolean;
  language: string;
  onChange: (value: string) => void;
  schema?: object;
  onMount?: OnMount;
  path?: string;
  tabIndex?: number;
  loading?: boolean;
  readOnly?: boolean;
  className?: string;
}) {
  return (
    <Editor
      theme={props.darkMode ? 'vs-dark' : 'vs-light'}
      className={cn(
        props.loading ? 'animate-pulse' : undefined,
        props.className,
      )}
      height={'100%'}
      language={props.language}
      value={props.value ?? ''}
      defaultPath={props.path}
      options={{
        scrollBeyondLastLine: false,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        minimap: { enabled: false },
        automaticLayout: true,
        tabIndex: props.tabIndex,
        readOnly: props.readOnly,
      }}
      onChange={(value) => {
        props.onChange(value || '');
      }}
      onMount={props.onMount}
      loading={<FullscreenLoading />}
    />
  );
}

function EditorHeader({
  label,
  children,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border flex items-center justify-between gap-4 border-b px-4 py-2">
      <div className="font-mono">{label}</div>
      {children}
    </div>
  );
}

export function JSONEditor(props: {
  value: string;
  darkMode: boolean;
  label: React.ReactNode;
  onSave: (value: string) => void;
  schema?: object;
}) {
  const [draft, setDraft] = React.useState(props.value);
  const editorId = React.useId();
  const filePath = `json-editor-${editorId}.json`;
  const [monaco, setMonaco] = React.useState<Monaco | undefined>(undefined);

  useMonacoJSONSchema(filePath, monaco, props.schema);

  React.useEffect(() => {
    setDraft(props.value);
  }, [props.value]);

  return (
    <div className="bg-card flex h-full min-h-0 flex-col">
      <EditorHeader label={props.label}>
        <Button
          size="nano"
          disabled={draft === props.value}
          title={draft === props.value ? 'No changes' : undefined}
          onClick={() => props.onSave(draft)}
        >
          Save
        </Button>
      </EditorHeader>
      <div className="min-h-0 grow">
        <CodeEditor
          darkMode={props.darkMode}
          language="json"
          value={props.value}
          path={filePath}
          onChange={(draft) => setDraft(draft)}
          onMount={function handleEditorDidMount(editor, monaco) {
            setMonaco(monaco);
            // cmd+S binding to save
            editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
              props.onSave(editor.getValue()),
            );

            // Handle JSON5 paste conversion
            editor.onDidPaste(async () => {
              const model = editor.getModel();
              if (!model) return;

              // Wait 20 ms for paste to complete
              setTimeout(async () => {
                const fullContent = model.getValue();
                if (!fullContent.trim()) return;

                const converted = parsePermsJSON(fullContent);
                if (converted.status === 'ok') {
                  model.setValue(JSON.stringify(converted.value, null, 2));
                }
              }, 20);
            });
          }}
        />
      </div>
    </div>
  );
}

export function JSONDiffEditor(props: {
  original: string;
  modified: string;
  darkMode: boolean;
  label: React.ReactNode;
  action?: React.ReactNode;
}) {
  const [sideBySide, setSideBySide] = useLocalStorage('diffSideBySide', false);
  const diffEditorRef = React.useRef<any>(null);

  React.useEffect(() => {
    const editor = diffEditorRef.current;
    if (!editor) return;
    editor.updateOptions({ renderSideBySide: sideBySide });
    editor.getOriginalEditor().updateOptions({
      lineNumbers: sideBySide ? 'on' : 'off',
    });
  }, [sideBySide]);

  return (
    <div className="bg-card flex h-full min-h-0 flex-col">
      <EditorHeader label={props.label}>
        <div className="flex items-center gap-2">
          <Button
            variant="subtle"
            size="nano"
            onClick={() => setSideBySide(!sideBySide)}
            title={sideBySide ? 'Inline diff' : 'Side-by-side diff'}
          >
            {sideBySide ? 'Inline' : 'Split'}
          </Button>
          {props.action}
        </div>
      </EditorHeader>
      <div className="min-h-0 grow">
        <DiffEditor
          theme={props.darkMode ? 'vs-dark' : 'vs-light'}
          height={'100%'}
          language="json"
          original={props.original}
          modified={props.modified}
          options={{
            scrollBeyondLastLine: false,
            overviewRulerLanes: 0,
            hideCursorInOverviewRuler: true,
            minimap: { enabled: false },
            automaticLayout: true,
            readOnly: true,
            domReadOnly: true,
            renderSideBySide: sideBySide,
            renderOverviewRuler: false,
          }}
          onMount={(editor) => {
            diffEditorRef.current = editor;
            if (!sideBySide) {
              editor.getOriginalEditor().updateOptions({ lineNumbers: 'off' });
            }
          }}
          loading={<FullscreenLoading />}
        />
      </div>
    </div>
  );
}

export type FenceLanguage =
  | 'jsx'
  | 'tsx'
  | 'javascript'
  | 'typescript'
  | 'bash'
  | 'json'
  | 'sql';

// The code sample's colours, one class per Prism token type; any other token
// (punctuation, operators, plain names) takes the text colour. Every one reads
// at 4.5:1 or more on the dashboard's panes and page in both themes.
const tokenClasses: [string[], string][] = [
  [['comment', 'prolog', 'doctype', 'cdata'], 'text-muted-foreground'],
  [
    ['keyword', 'atrule', 'important', 'selector'],
    'text-violet-800 dark:text-violet-300',
  ],
  [
    [
      'string',
      'char',
      'attr-value',
      'template-string',
      'regex',
      'inserted',
      'url',
    ],
    'text-emerald-800 dark:text-emerald-300',
  ],
  [
    ['number', 'boolean', 'constant', 'symbol'],
    'text-amber-800 dark:text-amber-300',
  ],
  [['function', 'class-name', 'builtin'], 'text-sky-800 dark:text-sky-300'],
  [
    ['tag', 'property', 'attr-name', 'deleted', 'variable'],
    'text-rose-800 dark:text-rose-300',
  ],
];

function tokenClass(types: string[]): string {
  for (const [names, className] of tokenClasses) {
    if (types.some((type) => names.includes(type))) return className;
  }
  return 'text-foreground';
}

// `darkMode` is kept for the callers: the colours follow the `dark` class.
export function Fence({
  code,
  language,
  style: _style,
  className: _className,
  copyable,
}: {
  code: string;
  darkMode?: boolean;
  language: FenceLanguage;
  className?: string;
  style?: React.CSSProperties;
  copyable?: boolean;
}) {
  const [copyLabel, setCopyLabel] = React.useState('Copy');
  return (
    <Highlight
      {...defaultProps}
      code={code.trimEnd()}
      language={language as Language}
      theme={{ plain: {}, styles: [] }}
    >
      {({ className, tokens, getTokenProps }) => {
        const codeBlock = (
          <pre
            className={cn(className, _className)}
            style={{
              backgroundColor: 'transparent',
              color: 'var(--foreground)',
              ..._style,
              marginTop: 0,
              marginBottom: 0,
              border: 'none',
            }}
          >
            <code>
              {tokens.map((line, lineIndex) => (
                <React.Fragment key={lineIndex}>
                  {line
                    .filter((token) => !token.empty)
                    .map((token, tokenIndex) => {
                      const { key, ...props } = getTokenProps({ token });
                      return (
                        <span
                          key={key || tokenIndex}
                          {...props}
                          className={cn(
                            props.className,
                            tokenClass(token.types),
                          )}
                        />
                      );
                    })}
                  {'\n'}
                </React.Fragment>
              ))}
            </code>
          </pre>
        );

        if (!copyable) {
          return codeBlock;
        }

        return (
          <div className="relative">
            <div className="absolute top-1 right-1 z-10 flex items-center">
              <Button
                variant="secondary"
                size="nano"
                onClick={(e) => {
                  copy(code);
                  setCopyLabel('Copied!');
                  setTimeout(() => {
                    setCopyLabel('Copy');
                  }, 2500);
                  e.preventDefault();
                  e.stopPropagation();
                }}
              >
                <CopyIcon aria-hidden="true" />
                {copyLabel}
              </Button>
            </div>
            {codeBlock}
          </div>
        );
      }}
    </Highlight>
  );
}
