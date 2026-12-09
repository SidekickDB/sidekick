import { id, init as initAdmin, lookup, tx } from '@sidekickdb/admin';
import { init as initCore, SidekickUnknownSchema } from '@sidekickdb/core';
import Json from '@uiw/react-json-view';
import { darkTheme } from '@uiw/react-json-view/dark';
import { lightTheme } from '@uiw/react-json-view/light';

import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  IconButton,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Label,
  Select,
  TextInput,
  useDialog,
} from '@/components/dash/ui';
import config from '@/lib/config';
import useLocalStorage from '@/lib/hooks/useLocalStorage';
import { attrsToSchema, dbAttrsToExplorerSchema } from '@/lib/schema';
import { DBAttr, SidekickApp, SchemaNamespace } from '@/lib/types';
import { Autocomplete } from '@base-ui/react';
import { SidekickReactWebDatabase } from '@sidekickdb/react';
import { Editor, Monaco, type OnMount } from '@monaco-editor/react';

import clsx from 'clsx';
import { createParser, createSerializer, parseAsBoolean } from 'nuqs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { debounce } from 'lodash';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '../resizable';
import { useDarkMode } from './DarkModeToggle';
import {
  ArrowRightLeftIcon,
  CircleAlertIcon,
  ClipboardIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  Save,
  SearchIcon,
  TerminalIcon,
  TrashIcon,
} from 'lucide-react';
import { infoToast, errorToast } from '@/lib/toast';
import { useSavedQueryState } from '@/lib/hooks/useSavedQueryState';
import { addSidekickLibs } from '@/lib/monaco';
import { parsePermsJSON } from '@/lib/parsePermsJSON';
import {
  apiSchemaToSidekickSchemaDef,
  generateSchemaTypescriptFile,
} from '@sidekickdb/platform';
import permsJsonSchema from '@/lib/permsJsonSchema';
import { useMonacoJSONSchema } from '@/lib/hooks/useMonacoJsonSchema';

const base64Parser = createParser({
  parse(value) {
    try {
      return JSON.parse(atob(value));
    } catch {
      return '';
    }
  },
  serialize(value) {
    return btoa(JSON.stringify(value));
  },
});

type CodeEditor = Parameters<OnMount>[0];

type SavedSandbox = {
  name: string;
  code: string;
  perms: string;
  runAsUser: string | null;
  ipOverride: string | null;
  originOverride: string | null;
  useAppPerms: boolean;
  lastSavedAt: string;
};

export function Sandbox({
  app,
  db,
  attrs,
  namespaces,
}: {
  app: SidekickApp;
  db: SidekickReactWebDatabase<any>;
  attrs: Record<string, DBAttr> | null;
  namespaces: SchemaNamespace[] | null;
}) {
  const consoleRef = useRef<HTMLDivElement>(null);

  const [rulesEditorMonaco, setRulesEditorMonaco] = useState<
    Monaco | undefined
  >(undefined);
  const rulesEditorPath = 'custom-permissions.json';
  const rulesEditorJsonSchema = useMemo(
    () => permsJsonSchema(namespaces),
    [namespaces],
  );
  useMonacoJSONSchema(
    rulesEditorPath,
    rulesEditorMonaco,
    rulesEditorJsonSchema,
  );

  const [selectedSandbox, setSelectedSandbox] = useState<string | null>(null);
  const selectedSandboxRef = useRef<string | null>(null);
  const saveDialogRef = useRef<{ onOpen: () => void } | null>(null);

  const [savedSandboxes, setSavedSandboxes] = useLocalStorage<SavedSandbox[]>(
    `sandboxes:${app.id}`,
    [],
  );

  const [sandboxCodeValue, setSandboxValue] = useSavedQueryState<string>(
    `code`,
    {
      ...base64Parser,
    },
    `sandboxCode:${app.id}`,
  );

  const [useAppPerms, setUseAppPerms] = useSavedQueryState<boolean>(
    'useAppPerms',
    parseAsBoolean.withDefault(true),
    `appPerms:${app.id}`,
    true,
  );

  const defaultIfNothingSaved = app?.rules
    ? JSON.stringify(app.rules, null, 2)
    : '';
  const [permsValue, setPermsValue] = useSavedQueryState<string>(
    'perms',
    {
      ...base64Parser,
    },
    `permsCode:${app.id}`,
    defaultIfNothingSaved,
  );

  // Make sure we copy the most up to date version of the sandbox
  // url updates are throttled
  const copyLink = () => {
    const serializers = {
      code: base64Parser,
      perms: base64Parser,
      useAppPerms: parseAsBoolean,
    };
    const serialize = createSerializer(serializers);

    const url = new URL(window.location.toString());
    const result = serialize(url, {
      code: sandboxCodeValue,
      perms: permsValue,
      useAppPerms: useAppPerms,
    });
    navigator.clipboard.writeText(result);
    infoToast('Copied permalink to code and permissions!');
  };

  const [runAsUserEmail, setRunAsUserEmail] = useLocalStorage(
    `runas:${app.id}`,
    '',
  );
  const [ipOverride, setIpOverride] = useLocalStorage(
    `ipOverride:${app.id}`,
    '',
  );
  const [originOverride, setOriginOverride] = useLocalStorage(
    `originOverride:${app.id}`,
    '',
  );
  const [hasUnsavedWork, setHasUnsavedWork] = useState(false);
  const saveCurrentDialog = useDialog();
  const [newSaveName, setNewSaveName] = useState('');

  const [dangerouslyCommitTx, setDangerouslyCommitTx] = useState(false);
  const [appendResults, setAppendResults] = useState(false);
  const [collapseQuery, setHideQuery] = useState(false);
  const [collapseLog, setCollapseLog] = useState(false);
  const [collapseTransaction, setCollapseTransaction] = useState(false);
  const [defaultCollapsed, setDefaultCollapsed] = useState(false);
  const [output, setOutput] = useState<any[]>([]);
  const [showRunning, setShowRunning] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isMonacoLoaded, setIsMonacoLoaded] = useState(false);
  const monacoRef = useRef<Monaco | null>(null);
  const monacoDisposables = useRef<Array<() => void>>([]);

  const { darkMode } = useDarkMode();

  const handlePermsPaste = async (e: any, editor: CodeEditor) => {
    const model = editor.getModel();
    if (!model) {
      return;
    }

    // Wait a tick for the paste to complete, then check the entire content
    setTimeout(async () => {
      const fullContent = model.getValue();

      if (!fullContent.trim()) {
        return;
      }

      const converted = parsePermsJSON(fullContent);

      if (converted.status === 'ok') {
        model.setValue(JSON.stringify(converted.value, null, 2));
      }
    }, 20);
  };

  // Add the schema types for the app's schema for better typesense
  useEffect(() => {
    const monaco = monacoRef.current;
    if (attrs && isMonacoLoaded && monaco) {
      for (const dispose of monacoDisposables.current) {
        dispose();
      }
      monacoDisposables.current = [];
      const schemaContent = schemaTs(attrs);
      monacoDisposables.current.push(
        monaco.languages.typescript.typescriptDefaults.addExtraLib(
          schemaContent,
          'file:///sidekick.schema.ts',
        ).dispose,
      );
      monacoDisposables.current.push(
        monaco.languages.typescript.typescriptDefaults.addExtraLib(
          tsTypesWithSchema,
          'file:///global.d.ts',
        ).dispose,
      );
    }
  }, [attrs, isMonacoLoaded]);

  // Keep refs in sync with state for Monaco keyboard shortcuts
  useEffect(() => {
    selectedSandboxRef.current = selectedSandbox;
    saveDialogRef.current = saveCurrentDialog;
  }, [selectedSandbox, saveCurrentDialog]);

  const trySaveCurrent = () => {
    if (selectedSandboxRef.current) {
      saveCurrent(selectedSandboxRef.current.trim());
    } else {
      saveDialogRef.current?.onOpen();
    }
  };

  /**
   * Saves the current sandbox as a new preset or if name exists, updates it.
   */
  const saveCurrent = (name: string) => {
    if (savedSandboxes.find((sb) => sb.name === name)) {
      const existingPreset = savedSandboxes.find((sb) => sb.name === name);
      if (existingPreset) {
        setSavedSandboxes([
          ...savedSandboxes.filter((sb) => sb.name !== name),
          {
            name,
            code: sandboxCodeValue,
            perms: permsValue,
            lastSavedAt: new Date().toString(),
            runAsUser: runAsUserEmail,
            ipOverride: ipOverride,
            originOverride: originOverride,
            useAppPerms,
          },
        ]);
      }
    } else {
      setSavedSandboxes([
        ...savedSandboxes,
        {
          name,
          code: sandboxCodeValue,
          perms: permsValue,
          lastSavedAt: new Date().toString(),
          runAsUser: runAsUserEmail,
          ipOverride: ipOverride,
          originOverride: originOverride,
          useAppPerms,
        },
      ]);
    }
    setHasUnsavedWork(false);
  };

  const loadPreset = (name: string) => {
    setSelectedSandbox(name);
    const saved = savedSandboxes.find((sb) => sb.name === name);
    if (!saved) {
      return;
    }
    setHasUnsavedWork(false);
    setSandboxValue(saved.code);
    setPermsValue(saved.perms);
    setRunAsUserEmail(saved.runAsUser ?? undefined);
    setUseAppPerms(saved.useAppPerms);
  };

  const deleteSandbox = (name: string) => {
    setSavedSandboxes(savedSandboxes.filter((sb) => sb.name !== name));
    if (selectedSandbox === name) {
      setSelectedSandbox(null);
    }
  };

  // if loading code from base64 query param, check if it matches
  // a saved sandbox
  useEffect(() => {
    if (!sandboxCodeValue) return;

    const matchingSandbox = savedSandboxes.find(
      (sb) =>
        sb.code === sandboxCodeValue &&
        sb.perms === permsValue &&
        sb.runAsUser === runAsUserEmail &&
        sb.useAppPerms === useAppPerms,
    );

    if (matchingSandbox) {
      setSelectedSandbox(matchingSandbox.name);
      setHasUnsavedWork(false);
    } else {
      setSelectedSandbox(null);
    }
  }, []);

  const checkUnsavedWork = useCallback(
    debounce(() => {
      if (!selectedSandbox) {
        setHasUnsavedWork(false);
        return;
      }
      const saved = savedSandboxes.find((sb) => sb.name === selectedSandbox);
      if (!saved) {
        return;
      }

      if (JSON.stringify(sandboxCodeValue) !== JSON.stringify(saved.code)) {
        setHasUnsavedWork(true);
        return;
      }
      if (JSON.stringify(permsValue) !== JSON.stringify(saved.perms)) {
        setHasUnsavedWork(true);
        return;
      }
      if (runAsUserEmail !== saved.runAsUser) {
        setHasUnsavedWork(true);
        return;
      }
      if (useAppPerms !== saved.useAppPerms) {
        setHasUnsavedWork(true);
        return;
      }
      setHasUnsavedWork(false);
    }, 300),
    [
      selectedSandbox,
      savedSandboxes,
      sandboxCodeValue,
      permsValue,
      runAsUserEmail,
      useAppPerms,
    ],
  );

  useEffect(() => {
    checkUnsavedWork();
  }, [checkUnsavedWork]);

  function out(
    type: 'log' | 'error' | 'query' | 'transaction' | 'eval',
    data: any,
    execTimeMs?: number,
  ) {
    setOutput((o) => o.concat({ type, data, execTimeMs }));
  }

  useEffect(() => {
    const coreDb = initCore({
      appId: app.id,
      apiURI: config.apiURI,
      websocketURI: config.websocketURI,
    });

    const unsubAttrs = coreDb._reactor.subscribeAttrs((_oAttrs: any) => {
      let unsubImmediately = setInterval(() => {
        if (unsubAttrs) {
          unsubAttrs();
          clearInterval(unsubImmediately);
        }
      }, 10);
      if (sandboxCodeValue) return;
      const schema = dbAttrsToExplorerSchema(_oAttrs);
      const ns = schema.at(0);
      setSandboxValue(initialSandboxValue(ns?.name || 'example'));
    });

    return unsubAttrs;
  }, []);

  useEffect(() => {
    consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight);
  }, [output]);

  const prettify = async (editor: CodeEditor) => {
    const code = editor.getValue();
    const [prettier, tsPlugin, estreePlugin] = await Promise.all([
      import('prettier/standalone'),
      import('prettier/plugins/typescript'),
      import('prettier/plugins/estree'),
    ]);

    const position = editor.getPosition();
    const model = editor.getModel();
    const offset = position && model ? model.getOffsetAt(position) : 0;

    const { formatted, cursorOffset } = await prettier.formatWithCursor(code, {
      cursorOffset: offset,
      parser: 'typescript',
      plugins: [estreePlugin.default, tsPlugin],
      printWidth: Math.min(100, editor.getLayoutInfo().viewportColumn),
    });

    // Make sure we're not going to override their edits
    if (code !== editor.getValue()) return;
    editor.setValue(formatted);
    const newOffset = editor.getModel()?.getPositionAt(cursorOffset);
    if (newOffset) {
      editor.setPosition(newOffset);
    }
  };

  const exec = async () => {
    if (isExecuting) return;

    setIsExecuting(true);
    const timer = setTimeout(() => setShowRunning(true), 200);
    const fin = () => {
      clearTimeout(timer);
      setShowRunning(false);
      setIsExecuting(false);
    };

    if (!appendResults) {
      setOutput([]);
    } else if (output.length) {
      out('eval', { id: Date.now() });
    }

    const adminDb = initAdmin({
      adminToken: app.admin_token,
      appId: app.id,
      apiURI: config.apiURI,
    }).asUser(runAsUserEmail ? { email: runAsUserEmail } : { guest: true });

    let rules: any;
    if (useAppPerms) {
      rules = app.rules ?? undefined;
    } else if (!useAppPerms && permsValue) {
      const parseResult = parsePermsJSON(permsValue);
      if (parseResult.status === 'error') {
        out('error', {
          message:
            'Oops! The permission rules you wrote did not parse as valid JSON.' +
            '\n\n' +
            'Please check your syntax and try again.',
        });
        fin();
        return;
      }
      rules = parseResult.value;
      setPermsValue(JSON.stringify(parseResult.value, null, 2));
    }

    const _console = {
      ...console,
      log: (...data: any[]) => {
        console.log(...data);
        out('log', data);
      },
    };

    const _db = {
      transact: async (s: any) => {
        try {
          const startTime = performance.now();
          const response = await adminDb.debugTransact(s, {
            rules,
            // @ts-expect-error because this is a private API - shh! 🤫
            __dangerouslyCommit: dangerouslyCommitTx,
            ip: ipOverride,
            origin: originOverride,
          });
          const execTimeMs = performance.now() - startTime;
          out('transaction', { response, rules }, execTimeMs);

          return { 'tx-id': response['tx-id'] };
        } catch (error: any) {
          out('error', { message: JSON.stringify(error, null, '  ') });
          const errorMessage =
            error?.hint?.errors?.[0]?.message ||
            'Transact error, see hint message for details';
          errorToast(errorMessage, { autoClose: 3000 });
          throw error;
        }
      },
      query: async (q: any, opts?: any) => {
        try {
          const startTime = performance.now();
          const response = await adminDb.debugQuery(q, {
            rules,
            ip: ipOverride,
            origin: originOverride,
            cardinalityInference: true,
            ...opts,
          });
          const execTimeMs = performance.now() - startTime;
          out('query', { response, rules }, execTimeMs);

          return response.result;
        } catch (error) {
          out('error', { message: JSON.stringify(error, null, '  ') });
          throw error;
        }
      },
      tx,
    };

    try {
      const body = `return (async () => {\n${sandboxCodeValue}\n})()`;

      let f: Function;
      try {
        f = new Function('console', 'db', 'id', 'tx', 'lookup', body);
      } catch (error) {
        out('error', {
          message:
            'Oops! There was an error evaluating your code. Please check your syntax and try again.',
        });
        throw error;
      }

      try {
        await f(_console, _db, id, tx, lookup);
      } catch (error: any) {
        out('error', {
          message: error?.message || 'Error running code',
        });
        throw error;
      }
    } catch (error) {
      console.error(error);
    } finally {
      fin();
    }
  };

  const execRef = useRef<() => void>(exec);
  execRef.current = exec;

  const PresetManager = () => {
    return (
      <div className="flex items-center gap-2">
        <Select
          onChange={(val) => {
            if (val) {
              loadPreset(val.value);
            }
          }}
          className="min-w-[200px]"
          visibleValue={
            hasUnsavedWork ? selectedSandbox + '*' : selectedSandbox
          }
          value={selectedSandbox || undefined}
          emptyLabel={
            <div className="text-muted-foreground">Saved Sandboxes...</div>
          }
          noOptionsLabel={
            <div className="p-2 text-sm opacity-60">No Saved Sandboxes</div>
          }
          options={savedSandboxes.map((sandbox) => ({
            label: sandbox.name,
            value: sandbox.name,
          }))}
        ></Select>
        {selectedSandbox && (
          <>
            <IconButton
              variant="subtle"
              className="text-destructive"
              onClick={() => {
                deleteSandbox(selectedSandbox);
              }}
              label="Delete Sandbox"
              icon={<TrashIcon />}
            />

            <IconButton
              disabled={!hasUnsavedWork}
              onClick={() => {
                saveCurrent(selectedSandbox.trim());
              }}
              icon={<Save />}
              label={`Save "${selectedSandbox}" with current sandbox`}
              variant="subtle"
            />
          </>
        )}
        <IconButton
          icon={<PlusIcon />}
          label="Save As..."
          onClick={() => {
            saveCurrentDialog.onOpen();
          }}
          variant="subtle"
        ></IconButton>
      </div>
    );
  };

  return (
    <>
      <Dialog title="Save Sandbox" {...saveCurrentDialog}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveCurrent(newSaveName.trim());
            saveCurrentDialog.onClose();
            setSelectedSandbox(newSaveName);
            setNewSaveName('');
          }}
        >
          <div className="pb-2">
            Enter a name to save the current sandbox as.
          </div>
          <TextInput
            autoFocus
            className="mt-0"
            label={<div className="pt-2 pb-0 font-normal">Sandbox Name</div>}
            value={newSaveName}
            onChange={setNewSaveName}
            ignorePasswordManager
          />
          <div className="flex justify-end pt-2">
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Dialog>
      <div className="border-border bg-background flex w-full justify-between border-b p-2 px-3">
        <PresetManager />
        <div className="flex items-center gap-8">
          <IconButton
            variant="subtle"
            label="Copy link to sandbox"
            onClick={() => {
              copyLink();
            }}
            icon={<ClipboardIcon />}
          />

          <Checkbox
            label={<div className="text-sm">Write to DB</div>}
            checked={dangerouslyCommitTx}
            onChange={setDangerouslyCommitTx}
          />
          <Button onClick={() => execRef.current()} disabled={showRunning}>
            {showRunning ? (
              <RefreshCwIcon className="animate-spin" />
            ) : (
              <PlayIcon />
            )}

            {showRunning ? 'Running...' : 'Run'}
          </Button>
        </div>
      </div>
      {dangerouslyCommitTx ? (
        <div className="border-b border-b-amber-100 bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:border-b-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
          <strong>Use caution!</strong> Successful transactions will update your
          app's DB!
        </div>
      ) : (
        <div className="border-b border-b-sky-200 bg-sky-50 px-2 py-1 text-xs text-sky-800 dark:border-b-sky-800 dark:bg-sky-900/80 dark:text-sky-300">
          <strong>Debug mode.</strong> Transactions will not update your app's
          DB.
        </div>
      )}
      <ResizablePanelGroup
        direction="horizontal"
        className="flex h-full flex-1 overflow-y-hidden"
      >
        <ResizablePanel className="border-border flex min-w-[24em] flex-1 flex-col border-r">
          <ResizablePanelGroup direction="vertical">
            <ResizablePanel
              minSize={20}
              className="border-border flex flex-1 flex-col border-b"
            >
              <div className="flex-1">
                <Editor
                  theme={darkMode ? 'vs-dark' : 'light'}
                  height={'100%'}
                  path="sandbox.ts"
                  language="typescript"
                  value={sandboxCodeValue}
                  onChange={(v) => {
                    setSandboxValue(v ?? '');
                  }}
                  options={{
                    scrollBeyondLastLine: false,
                    overviewRulerLanes: 0,
                    hideCursorInOverviewRuler: true,
                    minimap: { enabled: false },
                    automaticLayout: true,
                    lineNumbers: 'off',
                  }}
                  onMount={async (editor, monaco) => {
                    editor.addCommand(
                      monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
                      () => execRef.current(),
                    );

                    editor.addCommand(
                      monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
                      trySaveCurrent,
                    );

                    editor.addCommand(
                      monaco.KeyMod.Alt |
                        monaco.KeyMod.Shift |
                        monaco.KeyCode.KeyF,
                      () => prettify(editor),
                    );

                    // Set a base global.ts while we're loading types
                    // We'll remove it when we replace it with better types
                    // in the useEffect
                    monacoDisposables.current.push(
                      monaco.languages.typescript.typescriptDefaults.addExtraLib(
                        baseTsTypes,
                        'file:///global.d.ts',
                      ).dispose,
                    );

                    monaco.languages.typescript.typescriptDefaults.setCompilerOptions(
                      {
                        module: monaco.languages.typescript.ModuleKind.ESNext,
                        target: monaco.languages.typescript.ScriptTarget.ESNext,
                      },
                    );

                    monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions(
                      {
                        diagnosticCodesToIgnore: [
                          // top-level await without export
                          1375,
                        ],
                      },
                    );

                    // Load better types
                    await addSidekickLibs(monaco);

                    monacoRef.current = monaco;
                    setIsMonacoLoaded(true);
                  }}
                />
              </div>
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel
              minSize={10}
              className="border-border flex flex-col border-b"
            >
              <div className="border-border bg-muted flex flex-col gap-1 border-b px-2 py-1 text-xs">
                Context
              </div>
              {/* SidekickDB: each context field is an input group, the
                  variable as its addon, so the corners match. */}
              <div className="flex items-center gap-2 px-2 py-1">
                <Label className="text-xs font-normal">Set</Label>
                <EmailInput
                  key={app.id}
                  db={db}
                  email={runAsUserEmail || ''}
                  setEmail={setRunAsUserEmail}
                  onEnter={execRef.current}
                />
              </div>
              <div className="flex items-center gap-2 px-2 py-1">
                <Label className="text-xs font-normal">Set</Label>
                <ContextInput
                  name="request.ip"
                  value={ipOverride || ''}
                  onChange={setIpOverride}
                  onEnter={() => execRef.current()}
                />
              </div>
              <div className="flex items-center gap-2 px-2 py-1">
                <Label className="text-xs font-normal">Set</Label>
                <ContextInput
                  name="request.origin"
                  value={originOverride || ''}
                  onChange={setOriginOverride}
                  onEnter={() => execRef.current()}
                />
              </div>

              <div className="flex flex-1 flex-col">
                <div className="border-border bg-muted flex items-center gap-2 border-b px-2 py-1 text-xs">
                  Permissions
                  <div>
                    <Checkbox
                      label="Use saved app rules"
                      checked={useAppPerms}
                      onChange={(val) => setUseAppPerms(val)}
                    />
                  </div>
                </div>
                {useAppPerms ? null : (
                  <div className="border-b border-b-amber-100 bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:border-b-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
                    <strong>Use caution!</strong> Transactions above will be
                    evaluated with these rules.
                  </div>
                )}
                <div className="bg-background flex flex-1 overflow-hidden">
                  <div
                    className={clsx('flex-1', useAppPerms ? 'opacity-50' : '')}
                  >
                    {useAppPerms ? (
                      <Editor
                        theme={darkMode ? 'vs-dark' : 'light'}
                        key="app"
                        path="app-permissions.json"
                        value={
                          app.rules ? JSON.stringify(app.rules, null, 2) : ''
                        }
                        height={'100%'}
                        language="json"
                        options={{
                          ...editorOptions,
                          readOnly: true,
                        }}
                      />
                    ) : (
                      <Editor
                        theme={darkMode ? 'vs-dark' : 'light'}
                        key="custom"
                        path={rulesEditorPath}
                        value={permsValue}
                        onChange={(v) => setPermsValue(v ?? '')}
                        height={'100%'}
                        language="json"
                        options={editorOptions}
                        onMount={(editor, monaco) => {
                          editor.addCommand(
                            monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
                            () => execRef.current(),
                          );

                          editor.addCommand(
                            monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
                            trySaveCurrent,
                          );

                          let lastContent = '';

                          editor.onDidChangeModelContent(() => {
                            const currentContent = editor.getValue();
                            if (currentContent !== lastContent) {
                              lastContent = currentContent;
                            }
                          });

                          editor.onDidPaste((e) => handlePermsPaste(e, editor));

                          setRulesEditorMonaco(monaco);
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
        <ResizableHandle></ResizableHandle>
        <ResizablePanel className="flex min-w-[24em] flex-1 flex-col overflow-hidden">
          <div className="border-border bg-muted flex flex-col gap-1 border-b px-2 py-1 text-xs">
            <div className="flex gap-2">
              Output
              <Button size="nano" onClick={() => setOutput([])}>
                Clear
              </Button>
            </div>
            <div className="no-scrollbar flex gap-2 overflow-y-auto">
              <Checkbox
                labelClassName="whitespace-nowrap"
                label="Append results"
                checked={appendResults}
                onChange={setAppendResults}
              />
              <Checkbox
                labelClassName="whitespace-nowrap"
                label="Collapse data"
                checked={defaultCollapsed}
                onChange={setDefaultCollapsed}
              />
              <Checkbox
                labelClassName="whitespace-nowrap"
                label="Collapse query"
                checked={collapseQuery}
                onChange={setHideQuery}
              />
              <Checkbox
                labelClassName="whitespace-nowrap"
                label="Collapse log"
                checked={collapseLog}
                onChange={setCollapseLog}
              />
              <Checkbox
                labelClassName="whitespace-nowrap"
                label="Collapse transact"
                checked={collapseTransaction}
                onChange={setCollapseTransaction}
              />
            </div>
          </div>
          <div
            ref={consoleRef}
            className="bg-muted/50 flex w-full flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto p-4 text-xs"
          >
            {output.map((o, i) =>
              o.type === 'eval' ? (
                <div key={i} className="border-border my-6 border-b"></div>
              ) : (
                // SidekickDB: a card; the coloured title names the entry's
                // type (Solid Glass draws a card's edge itself).
                <Card key={i} size="sm" className="shrink-0 gap-0 py-0 text-xs">
                  <div
                    className={clsx(
                      'flex items-center justify-center gap-1.5 px-2 pt-1 font-mono font-bold',
                      {
                        'text-sky-600 dark:text-sky-400': o.type === 'log',
                        'text-destructive': o.type === 'error',
                        'text-teal-600 dark:text-teal-400': o.type === 'query',
                        'text-purple-600 dark:text-purple-400':
                          o.type === 'transaction',
                      },
                    )}
                  >
                    {/* SidekickDB: an icon per type, the entry's cue besides
                        the title's colour now that the card draws its edge. */}
                    <OutputIcon type={o.type} />
                    {o.type}{' '}
                    {o.execTimeMs != null
                      ? ` - (${o.execTimeMs.toFixed(1)} ms)`
                      : ''}
                  </div>
                  {o.type === 'log' && !collapseLog && (
                    <div className="flex flex-col gap-1 p-3">
                      {o.data.map((d: any, i: number) => (
                        <Data
                          key={i}
                          data={d}
                          collapsed={defaultCollapsed ? 1 : undefined}
                        />
                      ))}
                    </div>
                  )}
                  {o.type === 'error' && (
                    <div className="flex p-3">
                      <pre className="bg-background w-full overflow-x-auto p-1">
                        {o.data.message}
                      </pre>
                    </div>
                  )}
                  {o.type === 'query' && !collapseQuery && (
                    <div className="flex flex-col gap-2 p-3">
                      <div className="">Result</div>
                      <Data
                        data={o.data.response.result}
                        collapsed={defaultCollapsed ? 1 : undefined}
                      />
                      <div className="">Permissions Check</div>
                      <div className="flex flex-col gap-1">
                        {o.data.response.checkResults.map((cr: any) => {
                          return (
                            <div
                              key={cr.entity + '-' + cr.id + cr.label}
                              className={clsx(
                                'bg-muted flex flex-col gap-1 rounded-sm border px-2 py-1',
                                {
                                  'border-emerald-200 dark:border-emerald-600':
                                    Boolean(cr.check),
                                  'border-rose-200 dark:border-rose-600':
                                    !Boolean(cr.check),
                                },
                              )}
                            >
                              <div className="flex items-baseline gap-2">
                                {Boolean(cr.check) ? (
                                  <Badge
                                    variant="outline"
                                    className="font-bold text-emerald-700 dark:text-emerald-400"
                                  >
                                    Pass
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="destructive"
                                    className="font-bold"
                                  >
                                    Fail
                                  </Badge>
                                )}
                                <strong>{cr.entity}</strong>
                                <code>{cr.id}</code>
                                {cr.label ? <strong>{cr.label}</strong> : null}
                              </div>
                              <div>Record</div>
                              <Data data={cr.record} collapsed={0} />
                              <div>Check</div>
                              <div className="border-border bg-background border">
                                <span className="border-border bg-muted border-r px-2 font-bold">
                                  view
                                </span>
                                <code className="px-2">
                                  {cr.program?.['display-code'] ?? (
                                    <span className="text-muted-foreground">
                                      none
                                    </span>
                                  )}
                                </code>
                              </div>
                              <Data
                                data={cr.check}
                                collapsed={defaultCollapsed ? 1 : undefined}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {o.type === 'transaction' && !collapseTransaction && (
                    <div className="flex flex-col gap-2 p-3">
                      {o.data.response['all-checks-ok?'] ? (
                        <p className="bg-background rounded-sm border border-emerald-200 px-1 py-1 dark:border-emerald-600">
                          <Badge
                            variant="outline"
                            className="font-bold text-emerald-700 dark:text-emerald-400"
                          >
                            Success
                          </Badge>{' '}
                          All checks passed!
                        </p>
                      ) : (
                        <p className="bg-background rounded-sm border border-rose-200 px-1 py-1 dark:border-rose-600">
                          <Badge variant="destructive" className="font-bold">
                            Failed
                          </Badge>{' '}
                          Some checks did not pass.
                        </p>
                      )}

                      {o.data.response['committed?'] ? null : (
                        <p className="bg-background rounded-sm border border-amber-200 px-1 py-1 dark:border-amber-600">
                          <Badge
                            variant="outline"
                            className="font-bold text-amber-800 dark:text-amber-400"
                          >
                            Dry run
                          </Badge>{' '}
                          Changes were not written to the database.
                        </p>
                      )}

                      <div className="">Permissions Check</div>
                      {o.data.response['check-results'].map((cr: any) => (
                        <div
                          key={cr.entity + '-' + cr.id}
                          className={clsx(
                            'bg-muted flex flex-col gap-1 rounded-sm border px-2 py-1',
                            {
                              'border-emerald-200 dark:border-emerald-600':
                                cr['check-pass?'],
                              'border-rose-200 dark:border-rose-600':
                                !cr['check-pass?'],
                            },
                          )}
                        >
                          <div className="flex gap-2">
                            {cr['check-pass?'] ? (
                              <Badge
                                variant="outline"
                                className="font-bold text-emerald-700 dark:text-emerald-400"
                              >
                                Pass
                              </Badge>
                            ) : (
                              <Badge
                                variant="destructive"
                                className="font-bold"
                              >
                                Fail
                              </Badge>
                            )}
                            <strong className="border-border bg-background text-foreground rounded-sm border px-1">
                              {cr.action}
                            </strong>
                            <strong>{cr.etype}</strong>
                            <code>{cr.eid}</code>
                          </div>
                          <div>Value</div>
                          <Data
                            data={cr.bindings?.['new-data'] || cr.data?.updated}
                            collapsed={0}
                          />
                          <div>Check</div>
                          <div className="border-border bg-background border">
                            <span className="border-border bg-muted border-r px-2 font-bold">
                              {cr.action}
                            </span>
                            <code className="px-2">
                              {cr.program?.['display-code'] ?? (
                                <span className="text-muted-foreground">
                                  none
                                </span>
                              )}
                            </code>
                          </div>
                          <Data
                            data={cr['check-result']}
                            collapsed={defaultCollapsed ? 1 : undefined}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              ),
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </>
  );
}

function EmailInput({
  db,
  email,
  setEmail,
  onEnter,
}: {
  db: SidekickReactWebDatabase<SidekickUnknownSchema>;
  email: string;
  setEmail: (email: string) => void;
  onEnter: () => void;
}) {
  const { data } = db.useQuery({
    $users: {
      $: {
        where: {
          email: { $ilike: `%${email}%` },
        },
        limit: 10,
        fields: ['email'],
      },
    },
  });

  // @ts-ignore: expects users to have unknown properties
  const users: { id: string; email: string }[] = data?.$users || [];

  // SidekickDB: a Base UI Autocomplete (free text with suggestions) in
  // place of the Headless UI Combobox. It opens on focus and stays open
  // when the text is cleared, as `immediate` did, and the server does the
  // filtering. It is open only while there is something to show.
  const items = [
    ...(email ? [] : [{ value: '', label: '<none>' }]),
    ...users.map((user) => ({ value: user.email, label: user.email })),
  ];
  const [open, setOpen] = useState(false);
  const shown = open && items.length > 0;
  const anchorRef = useRef<HTMLDivElement>(null);

  return (
    <Autocomplete.Root
      items={items}
      filter={null}
      itemToStringValue={(item) => item.value}
      value={email}
      onValueChange={(value, details) => {
        setEmail(value);
        // Base UI opens on typed text only; the full list and <none> show
        // again once the text is deleted.
        if (value === '' && details.reason === 'input-change') {
          setOpen(true);
        }
      }}
      open={shown}
      onOpenChange={setOpen}
      openOnInputClick
    >
      <InputGroup ref={anchorRef} className="h-6 w-80">
        <InputGroupAddon>
          <InputGroupText className="font-mono text-xs">
            auth.email
          </InputGroupText>
        </InputGroupAddon>
        <Autocomplete.Input
          render={<InputGroupInput className="h-6 text-xs md:text-xs" />}
          aria-label="auth.email"
          autoComplete="off"
          placeholder="happyuser@example.com"
          onFocus={() => setOpen(true)}
          // Base UI reports a close only while the list is shown; with no
          // match it is hidden, so leaving the field closes it here, or a
          // later answer would open it under an unfocused field.
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            // Base UI clears the field on Escape while the popup is
            // closed; the stored email stays, as before.
            if (e.key === 'Escape' && !shown) {
              e.preventBaseUIHandler();
            }
            if (e.metaKey && e.key === 'Enter') {
              onEnter();
            }
          }}
        />
      </InputGroup>
      <Autocomplete.Portal>
        <Autocomplete.Positioner
          anchor={anchorRef}
          align="start"
          sideOffset={4}
          className="isolate z-50"
        >
          {/* Hidden while empty or closing: a close that starts while the
              list is empty never finishes its exit, and the closed pane
              would show again once items arrive. */}
          <Autocomplete.Popup
            data-slot="autocomplete-content"
            // A press on the list's own padding keeps the focus in the
            // field, so its blur does not close the list.
            onMouseDown={(e) => e.preventDefault()}
            className="bg-popover text-popover-foreground ring-foreground/10 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) overflow-hidden rounded-lg shadow-md ring-1 duration-100 data-empty:hidden data-ending-style:hidden"
          >
            <Autocomplete.List
              data-slot="autocomplete-list"
              className="max-h-72 scroll-py-1 overflow-y-auto overscroll-contain p-1"
            >
              {(item: { value: string; label: string }) => (
                <Autocomplete.Item
                  key={item.value}
                  value={item}
                  data-slot="autocomplete-item"
                  className="data-highlighted:bg-accent data-highlighted:text-accent-foreground flex cursor-default items-center rounded-md px-2 py-1 text-xs outline-hidden select-none"
                >
                  {item.label}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}

// SidekickDB: a request value to run the sandbox with, as an input group
// with the variable as its addon (the email field above has the same shape).
function ContextInput({
  name,
  value,
  onChange,
  onEnter,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  onEnter: () => void;
}) {
  return (
    <InputGroup className="h-6 w-80">
      <InputGroupAddon>
        <InputGroupText className="font-mono text-xs">{name}</InputGroupText>
      </InputGroupAddon>
      <InputGroupInput
        aria-label={name}
        className="h-6 text-xs md:text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.metaKey && e.key === 'Enter') {
            onEnter();
          }
        }}
      />
    </InputGroup>
  );
}

function OutputIcon({ type }: { type: string }) {
  const Icon =
    type === 'log'
      ? TerminalIcon
      : type === 'error'
        ? CircleAlertIcon
        : type === 'query'
          ? SearchIcon
          : ArrowRightLeftIcon;
  return <Icon aria-hidden className="size-3.5 shrink-0" />;
}

function Data({
  data,
  collapsed,
}: {
  data: any;
  collapsed?: boolean | number;
}) {
  const isObject = typeof data === 'object' && data !== null;
  const { darkMode: isDark } = useDarkMode();

  return (
    <div className="bg-background rounded-sm p-1">
      {isObject ? (
        <Json
          value={data}
          collapsed={collapsed}
          displayDataTypes={false}
          displayObjectSize={false}
          enableClipboard={false}
          indentWidth={2}
          style={{
            ...(isDark ? darkTheme : lightTheme),
            backgroundColor: 'transparent',
          }}
        />
      ) : (
        <pre style={{ fontSize: '0.675rem' }} className="overflow-x-auto">
          {JSON.stringify(data) ?? 'undefined'}
        </pre>
      )}
    </div>
  );
}

function isJsSimpleKey(str: string) {
  return /^[a-zA-Z0-9_]+$/.test(str);
}

function initialSandboxValue(name: string) {
  const nameQueryKeyCode = isJsSimpleKey(name) ? `${name}` : `["${name}"]`;
  const namePropCode = isJsSimpleKey(name) ? `.${name}` : `["${name}"]`;
  return `
// This is a space to hack on queries and mutations
// \`db\`, \`id\`, and \`lookup\` are all available globally
// Press Cmd/Ctrl + Enter to run the code

const res = await db.query({
  ${nameQueryKeyCode}: {
    $: {
      limit: 2,
    },
  },
});

const itemId = res${namePropCode}[0]?.id;

console.log('${name} ID:', itemId);

if (itemId) {
  await db.transact([
    db.tx${namePropCode}[itemId].update({ test: 1 }),
  ]);
}
`.trim();
}

const baseTsTypes = /* ts */ `
type SidekickDB = {
  transact: (steps) => Promise<number>;
  query: (iql, opts?: { ruleParams?: Record<string, any> }) => Promise<any>;
  tx: SidekickTx;
};

type SidekickTx = {
  [namespace: string]: {
    [id: string]: {
      create: (v: Record<string, any>) => any;
      update: (
        v: Record<string, any>,
        opts?: { upsert?: boolean | undefined },
      ) => any;
      merge: (v: Record<string, any>) => any;
      delete: () => any;
      link: (v: Record<string, string>) => any;
      unlink: (v: Record<string, string>) => any;
      ruleParams: (v: Record<string, any>) => any;
    };
  };
};

declare global {
  var db: SidekickDB;
  var tx: SidekickTx;
  function id(): string;
  function lookup(key: string, value: string): string;
}

export {};
`.trim();

// Generates the `sidekick.schema.ts` file from the attrs
const schemaTs = (attrs: Record<string, DBAttr>) => {
  const schema = apiSchemaToSidekickSchemaDef(
    attrsToSchema(Object.values(attrs)),
  );

  return generateSchemaTypescriptFile(schema, schema, '@sidekickdb/admin');
};

const tsTypesWithSchema = /* ts */ `
import {
  ValidQuery,
  SideQLResponse,
  TransactionChunk,
  TxChunk,
} from '@sidekickdb/core';
import schema, { type AppSchema } from './sidekick.schema';

type SidekickTx = TxChunk<AppSchema>;

type SidekickDB = {
  query<Q extends ValidQuery<Q, AppSchema>>(
    query: Q,
    opts?: { ruleParams?: Record<string, any> },
  ): Promise<SideQLResponse<AppSchema, Q, false>>;
  transact: (
    inputChunks: TransactionChunk<any, any> | TransactionChunk<any, any>[],
  ) => Promise<number>;
  tx: SidekickTx;
};

declare global {
  var db: SidekickDB;
  var tx: SidekickTx;
  function id(): string;
  function lookup(key: string, value: string): string;
}

export {};
`.trim();

const editorOptions = {
  scrollBeyondLastLine: false,
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  minimap: { enabled: false },
  automaticLayout: true,
  lineNumbers: 'off' as const,
};
