// SidekickDB: the backup download's store in
// components/dash/BackupDownloadDialog.tsx, without a DOM.
import { expect, test, vi } from 'vitest';

const picker = vi.hoisted(() => ({
  // Never settles: the test only counts how many runs reach the picker.
  showSaveFilePicker: vi.fn(() => new Promise(() => {})),
}));
vi.mock('native-file-system-adapter', () => picker);

import {
  currentDownload,
  openDownload,
  startDownload,
} from '@/components/dash/BackupDownloadDialog';
import type { SidekickApp, SidekickAppBackup } from '@/lib/types';

test('a second click on Download before the dialog re-renders starts no second run', async () => {
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const backup: SidekickAppBackup = {
    id: 'b1',
    isn: '1',
    backup_at: '2026-12-08T00:00:00Z',
    files_size: 0,
    db_size: 0,
    uncompressed_size: 100,
    description: null,
    expires_at: '2026-12-15T00:00:00Z',
  };
  openDownload({ id: 'a1' } as SidekickApp, backup, 'token');
  // The picker loads asynchronously before Download is enabled.
  await vi.waitFor(() => expect(currentDownload()?.pickerReady).toBe(true));
  const run = currentDownload()!.run;

  startDownload(run);
  startDownload(run);

  expect(picker.showSaveFilePicker).toHaveBeenCalledTimes(1);
  expect(currentDownload()?.state.kind).toBe('downloading');
  vi.unstubAllGlobals();
});
