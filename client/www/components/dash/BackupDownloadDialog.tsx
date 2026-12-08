import { useSyncExternalStore } from 'react';
import { Maximize2Icon, XIcon } from 'lucide-react';

import {
  BackupsManager,
  backupZipName,
  estimateZipSize,
  formatFileSize,
  toAppBackup,
  type AppBackup,
  type BackupDownloadProgress,
} from '@sidekickdb/platform';

import config from '@/lib/config';
import { messageFromSidekickError } from '@/lib/errors';
import { SidekickApp, SidekickAppBackup, SidekickIssue } from '@/lib/types';

import {
  Button,
  Card,
  Content,
  Dialog,
  SubsectionHeading,
} from '@/components/dash/ui';

import { formatTimestamp } from '@/components/dash/shared';
// SidekickDB: from the module without the toggle button (see darkMode.ts).
import { useDarkMode } from '@/components/dash/darkMode';

type DownloadProgress = BackupDownloadProgress & {
  // The picker-chosen destination name, folded into progress so the dialog
  // and pill can label where the zip is going.
  outputFilename: string;
};

type DownloadResult =
  | { via: 'picker'; filename: string }
  | { via: 'browser-default'; filename: string };

type SaveFileHandle = Awaited<
  ReturnType<typeof import('native-file-system-adapter').showSaveFilePicker>
>;

async function registerDownloadServiceWorker(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  // The service worker only backs native-file-system-adapter's fallback
  // writable, used to stream to disk on browsers without the File System Access
  // API. When the native API is present (Chromium), the picker returns a real
  // file handle and createWritable() streams straight to disk — no SW needed.
  if ('showSaveFilePicker' in window) {
    return;
  }

  try {
    await navigator.serviceWorker.register('/native-file-system-adapter-sw.js');
    // Bound the activation wait: `ready` can hang if the worker registers but
    // never activates, and the Download button waits on this — so a stall must
    // not wedge it. Worst case we proceed and the adapter falls back to a blob.
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 5000)),
    ]);
  } catch {
    // Registration failed — the adapter falls back to constructing a blob.
  }
}

async function downloadBackup(
  // Passed in already-loaded (not imported here): showSaveFilePicker must be
  // invoked synchronously from the click to keep the browser's transient
  // activation, so awaiting an import() first would trip a SecurityError.
  showSaveFilePicker: typeof import('native-file-system-adapter').showSaveFilePicker,
  token: string,
  appId: string,
  backup: AppBackup,
  setProgress: (p: DownloadProgress) => void,
  abortController: AbortController,
): Promise<DownloadResult> {
  const filename = backupZipName(backup);

  // Acquire the save destination first to prevent the the picker
  // frowm throwing a SecurityError on async access.
  const pickerHandle: SaveFileHandle = await showSaveFilePicker({
    suggestedName: filename,
    types: [
      {
        description: 'ZIP Archive',
        accept: { 'application/zip': ['.zip'] },
      },
    ],
  });

  // The dash token can't refresh mid-download, so withAuth just supplies it.
  const manager = new BackupsManager({
    appId,
    apiURI: config.apiURI,
    withAuth: (operation) => operation(token),
  });

  const outputFilename = pickerHandle?.name ?? filename;
  const writable = await pickerHandle.createWritable();

  // The shared pipeline owns ordering, progress, backpressure, and teardown;
  // this call supplies the browser-specific pieces. The caller's
  // AbortController reaches every fetch the pipeline makes — the caller
  // aborts it externally (e.g. cancel) and the pipeline tears everything
  // down itself on failure, so the discovery stream stops pulling from S3
  // either way.
  await manager.downloadArchive({
    backup,
    // The entity shards' `Content-Encoding: zstd` is decoded transparently
    // by the browser's fetch.
    fetchBody: async (url, signal) => {
      const res = await fetch(url, { signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res.body!;
    },
    sink: writable,
    createWriter: async (sink, signal) => {
      // Load the zip encoder on demand (kept out of the shared bundle).
      const { ZipWriter } = await import('@zip.js/zip.js');
      // zip64: without it any archive whose central-directory offset passes
      // 4GB writes a wrapped 32-bit offset and the zip is unreadable.
      // Everything else is left at zip.js's defaults: workers +
      // CompressionStream when available (compression and CRC32 run off the
      // main thread so a multi-GB backup doesn't jank the tab), each
      // degrading to an inline main-thread codec on browsers that lack them —
      // correctness (incl. zip64) is unaffected either way.
      return new ZipWriter(sink, { zip64: true, signal });
    },
    signal: abortController.signal,
    onProgress: (p) => setProgress({ ...p, outputFilename }),
  });
  return { via: 'picker', filename: pickerHandle.name ?? filename };
}

type DownloadDialogState =
  | { kind: 'confirm' }
  | { kind: 'downloading'; progress: DownloadProgress | null }
  | {
      kind: 'complete';
      result: DownloadResult;
      progress: DownloadProgress | null;
    }
  | { kind: 'error'; message: string; progress: DownloadProgress | null };

type DownloadStatus = DownloadDialogState['kind'];

// SidekickDB: the download lives in this module instead of a provider that
// pages/_app.tsx mounted on every page. Its dialog and pill use the
// dashboard's controls, which only dashboard pages style, so
// MainDashLayout mounts them (BackupDownloadDialog below). Each dashboard page
// mounts its own layout; the download, kept here, survives that remount and
// any client-side route change, as it did at the app root.
type Download = {
  // A new number for each download, so a late callback of a cancelled run
  // never touches a newer download of the same backup.
  run: number;
  app: SidekickApp;
  backup: SidekickAppBackup;
  // The dash API hands us the raw server row; the platform helpers
  // (downloadArchive, backupZipName, estimateZipSize) take the parsed shape.
  appBackup: AppBackup;
  token: string;
  open: boolean;
  state: DownloadDialogState;
  pickerReady: boolean;
  pickerError: boolean;
};

// At most one download at a time.
let current: Download | null = null;
// What backup rows read: changes a few times per download, never on progress
// ticks, so the rows do not re-render while bytes arrive.
let active: { id: string; status: DownloadStatus } | null = null;
let lastRun = 0;
const listeners = new Set<() => void>();
const abortControllers = new Map<number, AbortController>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setCurrent(next: Download | null) {
  current = next;
  if (!next) {
    active = null;
  } else if (
    active?.id !== next.backup.id ||
    active.status !== next.state.kind
  ) {
    active = { id: next.backup.id, status: next.state.kind };
  }
  listeners.forEach((listener) => listener());
}

// Changes the download of this run, if it is still the current one.
function update(run: number, change: (download: Download) => Download) {
  if (current?.run === run) setCurrent(change(current));
}

// The save picker must be invoked synchronously from the Download click, so
// we preload it (it also keeps the zip deps out of the shared bundle) and
// disable the button until it's ready.
let saveFilePicker:
  | typeof import('native-file-system-adapter').showSaveFilePicker
  | null = null;

function loadPicker(run: number) {
  update(run, (d) => ({ ...d, pickerError: false }));
  Promise.all([
    import('native-file-system-adapter').then((m) => {
      saveFilePicker = m.showSaveFilePicker;
    }),
    // Register the fallback's service worker up front (no-op on Chromium) so
    // it's active before we write, rather than installing it in the hot path.
    registerDownloadServiceWorker(),
  ])
    .then(() => update(run, (d) => ({ ...d, pickerReady: true })))
    .catch((e) => {
      // A rejected import / SW registration would otherwise leave the button
      // permanently disabled (and surface as an unhandled rejection). Flag it
      // so the user gets a retry instead of a dead button.
      console.error('Failed to prepare backup download', e);
      update(run, (d) => ({ ...d, pickerError: true }));
    });
}

// Open (or focus) the download dialog for a backup.
export function openDownload(
  app: SidekickApp,
  backup: SidekickAppBackup,
  token: string,
) {
  // Re-opening the active download's own row just resurfaces its dialog.
  if (current && current.backup.id === backup.id) {
    setOpen(current.run, true);
    return;
  }
  // Never clobber a download that's actively writing to disk. (Rows for
  // other backups are disabled in this state, so this is just a guard.)
  if (current && current.state.kind === 'downloading') return;
  // No active download, or the previous one is finished — start fresh.
  const run = ++lastRun;
  setCurrent({
    run,
    app,
    backup,
    appBackup: toAppBackup(backup),
    token,
    open: true,
    state: { kind: 'confirm' },
    pickerReady: false,
    pickerError: false,
  });
  loadPicker(run);
}

function setOpen(run: number, open: boolean) {
  update(run, (d) => ({ ...d, open }));
}

// Tear the download down entirely — dismiss a finished or not-yet-started
// download so no pill lingers.
function dismiss(run: number) {
  if (current?.run === run) setCurrent(null);
}

// Abort an in-flight download, then dismiss it. This is the only path that
// truly stops a running download.
function cancel(run: number) {
  abortControllers.get(run)?.abort();
  dismiss(run);
}

export async function startDownload(run: number) {
  const download = current;
  const showSaveFilePicker = saveFilePicker;
  // Only from the confirm step: a second click before the dialog re-renders
  // would otherwise start a second run.
  if (
    download?.run !== run ||
    download.state.kind !== 'confirm' ||
    !showSaveFilePicker
  ) {
    return;
  }
  const controller = new AbortController();
  abortControllers.set(run, controller);

  // While actively downloading, warn before a full page unload (tab close,
  // refresh, external/hard navigation) — that tears down the JS context and
  // aborts the download mid-write. Client-side in-app navigation is fine: the
  // download lives in this module, so it survives it and isn't blocked here.
  const warnBeforeUnload = (e: BeforeUnloadEvent) => {
    if (current?.run !== run || current.state.kind !== 'downloading') return;
    e.preventDefault();
    // Legacy browsers need a truthy returnValue to show the native prompt;
    // the typed member is deprecated, so assign it off a plain-object cast.
    (e as { returnValue: unknown }).returnValue = '';
  };
  window.addEventListener('beforeunload', warnBeforeUnload);

  update(run, (d) => ({
    ...d,
    state: { kind: 'downloading', progress: null },
  }));
  try {
    const result = await downloadBackup(
      showSaveFilePicker,
      download.token,
      download.app.id,
      download.appBackup,
      (progress) => {
        update(run, (d) =>
          d.state.kind === 'downloading'
            ? { ...d, state: { ...d.state, progress } }
            : d,
        );
      },
      controller,
    );
    update(run, (d) => ({
      ...d,
      state: {
        kind: 'complete',
        result,
        progress: d.state.kind === 'downloading' ? d.state.progress : null,
      },
    }));
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') {
      // Picker dismissed or the user cancelled — tear the download down so no
      // pill lingers. A cancelled run is gone already, and a newer download
      // for the same backup has another run, so dismiss leaves it alone.
      dismiss(run);
      return;
    }
    const msg =
      messageFromSidekickError(e as SidekickIssue) ||
      (e instanceof Error ? e.message : null) ||
      'Failed to download backup.';
    update(run, (d) => ({
      ...d,
      state: {
        kind: 'error',
        message: msg,
        progress: d.state.kind === 'downloading' ? d.state.progress : null,
      },
    }));
  } finally {
    abortControllers.delete(run);
    window.removeEventListener('beforeunload', warnBeforeUnload);
  }
}

// The current download, for tests.
export function currentDownload() {
  return current;
}

type BackupDownloadsApi = {
  // Open (or focus) the download dialog for a backup. The download itself
  // lives in this module, so it survives tab switches and route changes.
  open: (app: SidekickApp, backup: SidekickAppBackup, token: string) => void;
  // The single in-flight/finished download, so backup rows can label their own
  // button and disable the others while one is actively downloading.
  active: { id: string; status: DownloadStatus } | null;
};

export function useBackupDownloads(): BackupDownloadsApi {
  return {
    open: openDownload,
    active: useSyncExternalStore(
      subscribe,
      () => active,
      () => null,
    ),
  };
}

// The download's dialog, and its pill while the dialog is closed. Mounted by
// MainDashLayout, so it shows on every dashboard page.
export function BackupDownloadDialog() {
  const download = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  return download ? (
    <DownloadView key={download.run} download={download} />
  ) : null;
}

function DownloadView({ download }: { download: Download }) {
  const { darkMode } = useDarkMode();
  const { run, backup, appBackup, open, state, pickerReady, pickerError } =
    download;

  // The download outlives the modal. Closing mid-download minimizes to a pill
  // (see handleClose) while the state machine keeps running; dismissing tears
  // the whole download down.

  const sizeEstimate = estimateZipSize(appBackup);

  // Hide the dialog but keep the download running in the background; the
  // minimized pill takes over. Backdrop click / Escape route here too.
  const minimize = () => setOpen(run, false);

  // Closing the dialog chrome (backdrop / Escape / X) minimizes a running
  // download; for any other state it's a real dismiss.
  const handleClose = () => {
    if (state.kind === 'downloading') minimize();
    else dismiss(run);
  };

  const progress = state.kind === 'confirm' ? null : state.progress;
  // Percentage over the backup's uncompressed size. null (no bar) when the row
  // has no size. Reads can slightly exceed the recorded total, and a finished
  // download should read as 100%.
  const pct =
    progress?.bytesTotal != null && progress.bytesTotal > 0
      ? Math.min(
          100,
          state.kind === 'complete'
            ? 100
            : ((progress.bytesRead ?? 0) / progress.bytesTotal) * 100,
        )
      : null;

  let body;
  if (state.kind === 'confirm') {
    body = (
      <div className="flex flex-col gap-4">
        <SubsectionHeading>Download backup</SubsectionHeading>
        <Content>
          Download the snapshot from{' '}
          <strong>{formatTimestamp(backup.backup_at)}</strong>. This will
          download a zip file containing all entities and all files.
        </Content>
        {sizeEstimate ? (
          <Content>
            The zip file will be between{' '}
            <strong>{formatFileSize(sizeEstimate.min)}</strong> and{' '}
            <strong>{formatFileSize(sizeEstimate.max)}</strong>, depending on
            the compression ratio.
          </Content>
        ) : null}
        {pickerError ? (
          <Content className="text-red-600 dark:text-red-400">
            Couldn't prepare the download. Please retry.
          </Content>
        ) : null}
        <div className="flex flex-row gap-2">
          {pickerError ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => loadPicker(run)}
            >
              Retry
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              onClick={() => startDownload(run)}
              disabled={!pickerReady}
            >
              Download
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => dismiss(run)}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  } else if (
    state.kind === 'downloading' ||
    state.kind === 'complete' ||
    state.kind === 'error'
  ) {
    const entitiesDone = progress?.entitiesCompleted ?? 0;
    const entitiesTotal = progress?.entitiesTotal ?? null;
    const filesDone = progress?.filesCompleted ?? 0;
    const filesTotal = progress?.filesTotal ?? null;
    const savingVerb = state.kind === 'complete' ? 'Saved to' : 'Saving to';
    const progressBlock = (
      <div className="text-muted-foreground flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-baseline gap-3 tabular-nums">
          <span className="shrink-0">
            {entitiesTotal == null
              ? `Listing namespaces…`
              : `${entitiesDone.toLocaleString()} of ${entitiesTotal.toLocaleString()} namespaces`}
          </span>
          <span className="min-w-0 flex-1 truncate text-right font-mono">
            {progress?.currentEntity ?? ''}
          </span>
        </div>
        {filesTotal === 0 ? null : (
          <div className="flex min-w-0 items-baseline gap-3 tabular-nums">
            <span className="shrink-0">
              {filesTotal == null
                ? `Listing storage files…`
                : `${filesDone.toLocaleString()} of ${filesTotal.toLocaleString()} storage files`}
            </span>
            <span className="min-w-0 flex-1 truncate text-right font-mono">
              {progress?.currentFile ?? ''}
            </span>
          </div>
        )}
        <div className="flex min-w-0 items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate">
            {savingVerb}{' '}
            <span className="font-mono">{progress?.outputFilename ?? ''}</span>
          </span>
          <span className="shrink-0 tabular-nums">
            {formatFileSize(progress?.zipBytes ?? 0)}
            {pct != null ? ` · ${Math.round(pct)}%` : ''}
          </span>
        </div>
        {pct != null ? <ProgressBar pct={pct} className="mt-1 h-1.5" /> : null}
      </div>
    );

    if (state.kind === 'downloading') {
      body = (
        <div className="flex min-w-0 flex-col gap-4">
          <SubsectionHeading>Downloading backup</SubsectionHeading>
          {progressBlock}
          <div className="flex flex-row gap-2">
            <Button type="button" variant="secondary" onClick={minimize}>
              Minimize
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => cancel(run)}
            >
              Cancel download
            </Button>
          </div>
        </div>
      );
    } else if (state.kind === 'complete') {
      body = (
        <div className="flex min-w-0 flex-col gap-4">
          <SubsectionHeading>Download complete</SubsectionHeading>
          <div className="text-muted-foreground flex min-w-0 flex-col gap-1">
            <div className="tabular-nums">
              {entitiesDone.toLocaleString()} namespaces
            </div>
            {filesTotal === 0 ? null : (
              <div className="tabular-nums">
                {filesDone.toLocaleString()} storage files
              </div>
            )}
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="min-w-0 flex-1 truncate">
                Saved to{' '}
                <span className="font-mono">
                  {progress?.outputFilename ?? backupZipName(appBackup)}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatFileSize(progress?.zipBytes ?? 0)}
              </span>
            </div>
          </div>
          <div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => dismiss(run)}
            >
              Close
            </Button>
          </div>
        </div>
      );
    } else {
      body = (
        <div className="flex min-w-0 flex-col gap-4">
          <SubsectionHeading>Download failed</SubsectionHeading>
          {progressBlock}
          <div className="rounded-sm border border-red-200 bg-red-50 p-3 text-sm break-words text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {state.message}
          </div>
          <div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => dismiss(run)}
            >
              Close
            </Button>
          </div>
        </div>
      );
    }
  }

  // Show the pill whenever a run is live/finished but the dialog is closed.
  const minimized = !open && state.kind !== 'confirm';
  const pillTitle =
    state.kind === 'complete'
      ? 'Download complete'
      : state.kind === 'error'
        ? 'Download failed'
        : 'Downloading backup';

  return (
    <>
      <Dialog title="Download backup" open={open} onClose={handleClose}>
        {body}
      </Dialog>
      {minimized ? (
        <div className={darkMode ? 'dark' : ''}>
          <Card
            size="sm"
            className="fixed right-4 bottom-4 z-50 w-72 max-w-[calc(100vw-2rem)] px-3"
          >
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={() => setOpen(run, true)}
                className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 text-left"
                title="Show download"
              >
                <div className="flex items-center gap-1.5">
                  <Maximize2Icon className="size-3.5 shrink-0 opacity-60" />
                  <span className="min-w-0 flex-1 truncate">{pillTitle}</span>
                  {pct != null && state.kind === 'downloading' ? (
                    <span className="text-muted-foreground shrink-0 tabular-nums">
                      {Math.round(pct)}%
                    </span>
                  ) : null}
                </div>
                <span className="text-muted-foreground truncate font-mono text-xs">
                  {progress?.outputFilename ?? backupZipName(appBackup)}
                </span>
                {state.kind === 'downloading' && pct != null ? (
                  <ProgressBar pct={pct} className="mt-0.5 h-1" />
                ) : null}
              </button>
              <button
                type="button"
                onClick={() =>
                  state.kind === 'downloading' ? cancel(run) : dismiss(run)
                }
                className="shrink-0 cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
                title={
                  state.kind === 'downloading' ? 'Cancel download' : 'Dismiss'
                }
              >
                <XIcon className="size-4" />
              </button>
            </div>
          </Card>
        </div>
      ) : null}
    </>
  );
}

function ProgressBar({ pct, className }: { pct: number; className: string }) {
  return (
    <div
      className={`bg-foreground/10 w-full overflow-hidden rounded-full ${className}`}
    >
      <div
        className="bg-muted-foreground h-full rounded-full transition-[width] duration-150"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
