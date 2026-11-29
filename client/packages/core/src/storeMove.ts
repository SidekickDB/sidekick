// SidekickDB: moves what an older client stored under the old project name
// into the store this client uses. IndexedDB (IndexedDBStorage.ts) and the
// device stores (@sidekickdb/react-native, react-native-mmkv, expo-sqlite)
// all merge the same way:
//
// - a key the new store does not have is copied;
// - a key it already has keeps its value, except the queue of pending
//   transactions (kv "pendingMutations"), which becomes the union of both:
//   for the same event id the new store's entry wins;
// - the store's meta record lists every copied key;
// - the time of the last auth cookie sync (kv "lastSyncedUserCookie") is not
//   copied, so a client with a first-party route handler syncs the cookie
//   under its new name on its first start.
//
// The merge only adds, so it can run again after an interrupted move, from
// two tabs at once, or for an old store that a tab still running an older
// client wrote again, without overwriting anything. The caller deletes the
// old store only after the merge has been written.

import {
  META_KEY,
  type Meta,
  type ObjectMeta,
  type StoreInterfaceStoreName,
} from './utils/PersistedObject.ts';

const PENDING_MUTATIONS = 'pendingMutations';
// Reactor.js, COOKIE_SYNC_LAST_UPDATED_KEY.
const COOKIE_SYNC_KEY = 'lastSyncedUserCookie';

function mutationEntries(value: any): Array<[string, any]> {
  const entries = typeof value === 'string' ? JSON.parse(value) : value;
  return Array.isArray(entries) ? entries : [];
}

/**
 * The writes that merge an old store's entries into the new store.
 *
 * @param newKeys the keys the new store has now
 * @param newValue the new store's value for META_KEY and "pendingMutations"
 *   (only asked for keys in newKeys)
 */
export function entriesToMove(
  storeName: StoreInterfaceStoreName,
  oldEntries: Array<[string, any]>,
  newKeys: Set<string>,
  newValue: (key: string) => any,
): Array<[string, any]> {
  const writes: Array<[string, any]> = [];
  const copied: string[] = [];
  let oldMeta: Meta<string> | null = null;
  for (const [key, value] of oldEntries) {
    if (key === META_KEY) {
      oldMeta = value;
    } else if (storeName === 'kv' && key === COOKIE_SYNC_KEY) {
      continue;
    } else if (!newKeys.has(key)) {
      writes.push([key, value]);
      copied.push(key);
    } else if (storeName === 'kv' && key === PENDING_MUTATIONS) {
      const current = mutationEntries(newValue(key));
      const ids = new Set(current.map(([id]) => id));
      const added = mutationEntries(value).filter(([id]) => !ids.has(id));
      if (added.length) {
        writes.push([key, [...current, ...added]]);
      }
    }
  }
  if (copied.length) {
    const meta: Meta<string> | null = newKeys.has(META_KEY)
      ? newValue(META_KEY)
      : null;
    const objects: Record<string, ObjectMeta> = { ...meta?.objects };
    const now = Date.now();
    for (const key of copied) {
      objects[key] = oldMeta?.objects?.[key] ?? {
        createdAt: now,
        updatedAt: now,
        size: 0,
      };
    }
    writes.push([META_KEY, { ...meta, objects }]);
  }
  return writes;
}

export type MoveSource = {
  getAllKeys(): Promise<string[]>;
  getItem(key: string): Promise<any>;
};

export type MoveTarget = MoveSource & {
  multiSet(keyValuePairs: Array<[string, any]>): Promise<void>;
};

/**
 * Merges `from` into `to` (see entriesToMove), then calls `removeFrom`. Never
 * rejects. `removeFrom` runs only when the old store could be listed and the
 * copy was written and read back (or there was nothing to copy); otherwise
 * `from` is kept, the error is logged, and the next start tries again. A
 * value that cannot be read (for example invalid JSON) is logged and left
 * out, so it cannot stop the rest from moving.
 */
export async function moveStore(
  storeName: StoreInterfaceStoreName,
  from: MoveSource | null,
  to: MoveTarget,
  removeFrom: () => Promise<void>,
): Promise<void> {
  if (!from) return;
  try {
    const oldEntries: Array<[string, any]> = [];
    for (const key of await from.getAllKeys()) {
      try {
        oldEntries.push([key, await from.getItem(key)]);
      } catch (e) {
        console.error(
          `Left out the unreadable key ${key} of the old ${storeName} store.`,
          e,
        );
      }
    }
    if (oldEntries.length) {
      const newKeys = new Set(await to.getAllKeys());
      const values = new Map<string, any>();
      for (const key of [META_KEY, PENDING_MUTATIONS]) {
        if (newKeys.has(key)) values.set(key, await to.getItem(key));
      }
      const writes = entriesToMove(storeName, oldEntries, newKeys, (key) =>
        values.get(key),
      );
      if (writes.length) {
        await to.multiSet(writes);
        const written = new Set(await to.getAllKeys());
        if (writes.some(([k]) => !written.has(k))) {
          throw new Error('The copy was not written');
        }
      }
    }
  } catch (e) {
    console.error(
      `Could not move the ${storeName} store from its old name. It is kept and moved on the next start.`,
      e,
    );
    return;
  }
  try {
    await removeFrom();
  } catch (e) {
    console.error(`Could not delete the old ${storeName} store.`, e);
  }
}
