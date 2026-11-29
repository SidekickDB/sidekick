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
const CURRENT_USER = 'currentUser';
// A field of the new kv store's meta record: the event ids of pending
// transactions already moved into it, so an old store that is read again
// cannot add them a second time. (The meta record keeps fields it does not
// know; a key of its own would show among the store's keys.)
const MOVED_IDS = 'movedPendingIds';
// Reactor.js, COOKIE_SYNC_LAST_UPDATED_KEY.
const COOKIE_SYNC_KEY = 'lastSyncedUserCookie';

/** The keys whose value in the new store entriesToMove asks for. */
export const NEW_VALUES_USED = [META_KEY, PENDING_MUTATIONS, CURRENT_USER];

const parsed = (value: any) =>
  typeof value === 'string' ? JSON.parse(value) : value;

function mutationEntries(value: any): Array<[string, any]> {
  const entries = parsed(value);
  return Array.isArray(entries) ? entries : [];
}

/**
 * The writes that merge an old store's entries into the new store.
 *
 * Pending transactions of the old store are left out (with a warning) when
 * both stores have a signed-in user (or signed-out state) and the users
 * differ: they would be sent with another user's credentials.
 *
 * @param newKeys the keys the new store has now
 * @param newValue the new store's value for a key in NEW_VALUES_USED (only
 *   asked for keys in newKeys)
 * @param oldUser the old store's currentUser entry, when it is not among
 *   oldEntries (`[value]`, or `[]` when the old store has none)
 */
export function entriesToMove(
  storeName: StoreInterfaceStoreName,
  oldEntries: Array<[string, any]>,
  newKeys: Set<string>,
  newValue: (key: string) => any,
  oldUser?: [any?],
): Array<[string, any]> {
  const writes: Array<[string, any]> = [];
  const copied: string[] = [];
  let oldMeta: Meta<string> | null = null;
  const inOld = oldEntries.find(([k]) => k === CURRENT_USER);
  const oldUserEntry = inOld ? [inOld[1]] : (oldUser ?? []);
  const otherUser =
    oldUserEntry.length > 0 &&
    newKeys.has(CURRENT_USER) &&
    (parsed(oldUserEntry[0])?.id ?? null) !==
      (parsed(newValue(CURRENT_USER))?.id ?? null);
  const meta: (Meta<string> & { [MOVED_IDS]?: string[] }) | null = newKeys.has(
    META_KEY,
  )
    ? newValue(META_KEY)
    : null;
  const movedIds = new Set<string>(meta?.[MOVED_IDS] ?? []);
  const movedNow: string[] = [];
  for (const [key, value] of oldEntries) {
    if (key === META_KEY) {
      oldMeta = value;
    } else if (storeName !== 'kv' || key !== PENDING_MUTATIONS) {
      if (storeName === 'kv' && key === COOKIE_SYNC_KEY) continue;
      if (!newKeys.has(key)) {
        writes.push([key, value]);
        copied.push(key);
      }
    } else {
      const current = newKeys.has(key) ? mutationEntries(newValue(key)) : [];
      const ids = new Set(current.map(([id]) => id));
      const added = mutationEntries(value).filter(
        ([id]) => !ids.has(id) && !movedIds.has(id),
      );
      if (!added.length) continue;
      if (otherUser) {
        console.warn(
          `Left out ${added.length} pending transaction(s) of the old store: they belong to another user than the one signed in now.`,
        );
        continue;
      }
      writes.push([key, [...current, ...added]]);
      if (!newKeys.has(key)) copied.push(key);
      movedNow.push(...added.map(([id]) => id));
    }
  }
  if (copied.length || movedNow.length) {
    const objects: Record<string, ObjectMeta> = { ...meta?.objects };
    const now = Date.now();
    for (const key of copied) {
      objects[key] = oldMeta?.objects?.[key] ?? {
        createdAt: now,
        updatedAt: now,
        size: 0,
      };
    }
    writes.push([
      META_KEY,
      movedNow.length
        ? { ...meta, objects, [MOVED_IDS]: [...movedIds, ...movedNow] }
        : { ...meta, objects },
    ]);
  }
  return writes;
}

export type MoveSource = {
  getAllKeys(): Promise<string[]>;
  /** The stored JSON text, or null. */
  getRaw(key: string): Promise<string | null>;
};

export type MoveTarget = MoveSource & {
  multiSet(keyValuePairs: Array<[string, any]>): Promise<void>;
};

const readJSON = (raw: string | null) =>
  raw === null ? null : JSON.parse(raw);

/**
 * Merges `from` into `to` (see entriesToMove), then calls `removeFrom`. Never
 * rejects. `removeFrom` runs only when every key of the old store was read
 * and copied or was invalid JSON (logged; it goes with the old store), and
 * the copy was read back. Any other failure keeps `from` whole, logs the
 * error, and the next start tries again.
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
      const raw = await from.getRaw(key);
      try {
        oldEntries.push([key, readJSON(raw)]);
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
        console.error(
          `Left out the key ${key} of the old ${storeName} store: it is not valid JSON.`,
          e,
        );
      }
    }
    if (oldEntries.length) {
      const newKeys = new Set(await to.getAllKeys());
      const values = new Map<string, any>();
      for (const key of NEW_VALUES_USED) {
        if (newKeys.has(key)) values.set(key, readJSON(await to.getRaw(key)));
      }
      const writes = entriesToMove(storeName, oldEntries, newKeys, (key) =>
        values.get(key),
      );
      if (writes.length) {
        await to.multiSet(writes);
        for (const [key, value] of writes) {
          const back = await to.getRaw(key);
          if (back !== JSON.stringify(value)) {
            throw new Error(`The copy of ${key} was not written`);
          }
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
