import {
  Meta,
  META_KEY,
  ObjectMeta,
  StoreInterface,
  StoreInterfaceStoreName,
} from './utils/PersistedObject.ts';
import { entriesToMove, NEW_VALUES_USED } from './storeMove.ts';
import { areObjectsDeepEqual } from './utils/object.js';

// Any time these are updates to the data format or new stores are added,
// the version must be updated.
// onupgradeneeded will be called, which is where you can
// move objects from one idb to another.
// We create a new IDB for each version change instead of
// using their built-in versioning because they have no ability
// to roll back and if multiple tabs are active, then you'll just
// be stuck.
const version = 6;

const storeNames = ['kv', 'querySubs', 'syncSubs'] as const;

// Check that we're not missing a store name in storeNames
type MissingStoreNames = Exclude<
  StoreInterfaceStoreName,
  (typeof storeNames)[number]
>;
const _exhaustiveCheck: never = null as MissingStoreNames;

function logErrorCb(source: string) {
  return function logError(event) {
    console.error('Error in IndexedDB event', { source, event });
  };
}

// SidekickDB: the database names of clients from before the rename. Each page
// load moves the data of an old database that exists into this client's
// database and then deletes the old one (storeMove.ts says how the data
// merges).
const oldDbName = (appId: string, v: number) => `instant_${appId}_${v}`;

// The move waits at most this long for each open, listing or delete of an old
// database. A request on a database another tab holds open can stay without
// an event until that tab closes it; the move then stops for this page load
// without deleting anything, and the SDK starts on the new database.
const STEP_TIMEOUT_MS = 2000;
// Entries copied per transaction, so a large cache is never held whole.
const CHUNK_SIZE = 100;
// kv (auth, pending transactions) first, the query cache last.
const moveOrder: StoreInterfaceStoreName[] = ['kv', 'syncSubs', 'querySubs'];

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(new Error(`No answer within ${STEP_TIMEOUT_MS} ms: ${what}`)),
      STEP_TIMEOUT_MS,
    );
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

// Opens `name`. Resolves null only when the database does not exist (the
// empty database the open created is deleted again); rejects when it exists
// but cannot be opened, or on no answer within STEP_TIMEOUT_MS.
function openIfExists(name: string): Promise<IDBDatabase | null> {
  let gaveUp = false;
  const open = new Promise<IDBDatabase | null>((resolve, reject) => {
    let created = false;
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => {
      created = true;
      request.transaction?.abort();
      request.result.close();
    };
    request.onsuccess = () => {
      const db = request.result;
      if (gaveUp) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      if (!created) {
        reject(request.error ?? new Error(`Could not open ${name}`));
        return;
      }
      void deleteDb(name).then(() => resolve(null));
    };
  });
  return withTimeout(open, `open ${name}`).catch((e) => {
    gaveUp = true;
    throw e;
  });
}

async function dbExists(name: string): Promise<boolean> {
  if (typeof indexedDB.databases === 'function') {
    try {
      const dbs = await withTimeout(indexedDB.databases(), 'list databases');
      return dbs.some((d) => d.name === name);
    } catch (_e) {}
  }
  const db = await openIfExists(name);
  db?.close();
  return !!db;
}

// Resolves once the delete succeeded, failed (logged), is blocked by another
// tab (the browser deletes it when that tab closes it), or after
// STEP_TIMEOUT_MS. The old database is empty by then, apart from its meta
// record, so one that survives holds nothing to move again.
function deleteDb(name: string): Promise<void> {
  const deleted = new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = (event) => {
      logErrorCb(`Could not delete the old database ${name}`)(event);
      resolve();
    };
    request.onblocked = () => resolve();
  });
  return withTimeout(deleted, `delete ${name}`).catch(() => {});
}

// The next CHUNK_SIZE entries of an old store, its meta record and (kv) its
// currentUser entry (`[]` when it has none).
async function readChunk(
  oldDb: IDBDatabase,
  storeName: StoreInterfaceStoreName,
): Promise<{
  entries: Array<[string, any]>;
  meta: any;
  user: [any?];
  more: boolean;
}> {
  const tx = oldDb.transaction(storeName, 'readonly');
  const store = tx.objectStore(storeName);
  const metaReq = store.get(META_KEY);
  const userReq = store.get('currentUser');
  const cursorReq = store.openCursor();
  const entries: Array<[string, any]> = [];
  let more = false;
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (!cursor) return;
    if (cursor.key === META_KEY) {
      cursor.continue();
    } else if (entries.length === CHUNK_SIZE) {
      more = true;
    } else {
      entries.push([cursor.key as string, cursor.value]);
      cursor.continue();
    }
  };
  await done(tx);
  const user: [any?] = userReq.result === undefined ? [] : [userReq.result];
  return { entries, meta: metaReq.result, user, more };
}

// Merges entries into the new store in one transaction.
async function mergeChunk(
  db: IDBDatabase,
  storeName: StoreInterfaceStoreName,
  oldEntries: Array<[string, any]>,
  oldUser?: [any?],
): Promise<void> {
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  const keysReq = store.getAllKeys();
  const valueReqs = NEW_VALUES_USED.map((k) => [k, store.get(k)] as const);
  // Requests in a transaction complete in order.
  valueReqs[valueReqs.length - 1][1].onsuccess = () => {
    const values = Object.fromEntries(valueReqs.map(([k, r]) => [k, r.result]));
    const writes = entriesToMove(
      storeName,
      oldEntries,
      new Set(keysReq.result as string[]),
      (k) => values[k],
      oldUser,
    );
    for (const [k, v] of writes) {
      store.put(v, k);
    }
  };
  await done(tx);
}

// Removes the moved entries from the old store, each only if it still holds
// the value that was read: a write a tab of an earlier release made since the
// read stays, and moves on a later load.
async function removeKeys(
  oldDb: IDBDatabase,
  storeName: StoreInterfaceStoreName,
  entries: Array<[string, any]>,
): Promise<void> {
  const tx = oldDb.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  for (const [k, v] of entries) {
    const req = store.get(k);
    req.onsuccess = () => {
      if (areObjectsDeepEqual(req.result, v)) store.delete(k);
    };
  }
  await done(tx);
}

// Moves the old database's entries chunk by chunk: each chunk is merged into
// `db` in one transaction and only then removed from the old database. A
// move that stops (closed tab, error, quota) goes on from there on the next
// load, and what was moved is no longer in the old database, so it cannot
// be merged a second time. Resolves the old database's version once all of
// it was moved, 0 when it does not exist; rejects when it cannot be read.
async function moveOldDb(name: string, db: IDBDatabase): Promise<number> {
  const oldDb = await openIfExists(name);
  if (!oldDb) return 0;
  try {
    for (const storeName of moveOrder) {
      if (!oldDb.objectStoreNames.contains(storeName)) continue;
      // Bounded in case another tab keeps writing the same keys.
      for (let i = 0; i < 1000; i++) {
        const { entries, meta, user, more } = await readChunk(oldDb, storeName);
        if (!entries.length) break;
        const withMeta: Array<[string, any]> =
          meta === undefined ? entries : [[META_KEY, meta], ...entries];
        await mergeChunk(db, storeName, withMeta, user);
        await removeKeys(oldDb, storeName, entries);
        if (!more) break;
      }
    }
    return oldDb.version;
  } finally {
    oldDb.close();
  }
}

// Deletes the old database only if nothing was written to it since the move.
// Opening it at a higher version waits until every other tab has closed it;
// the upgrade then finds only meta records and the database is deleted, or
// finds data (a tab of an earlier release wrote it after the move) and is
// aborted, leaving that data for a later load. Not waited for: if this page
// closes first, the request goes with it and nothing is deleted.
function deleteIfUnused(name: string, version: number): void {
  let unused = false;
  const request = indexedDB.open(name, version + 1);
  request.onupgradeneeded = () => {
    const tx = request.transaction!;
    const names = [...request.result.objectStoreNames];
    let left = names.length;
    if (!left) unused = true;
    for (const n of names) {
      const keysReq = tx.objectStore(n).getAllKeys();
      keysReq.onsuccess = () => {
        if (keysReq.result.some((k) => k !== META_KEY)) {
          tx.abort();
          request.result.close();
        } else if (--left === 0) {
          unused = true;
        }
      };
    }
  };
  request.onsuccess = () => {
    request.result.close();
    if (unused) indexedDB.deleteDatabase(name);
  };
  request.onerror = () => {};
}

// Version 5 kept everything in its kv store, the query cache as one
// `querySubs` value. Merged like the others (copied where missing), so it can
// run again on a later load.
async function moveV5(name: string, db: IDBDatabase): Promise<boolean> {
  const oldDb = await openIfExists(name);
  if (!oldDb) return false;
  let entries: Array<[string, any]> = [];
  try {
    if (oldDb.objectStoreNames.contains('kv')) {
      const tx = oldDb.transaction('kv', 'readonly');
      const keysReq = tx.objectStore('kv').getAllKeys();
      const valuesReq = tx.objectStore('kv').getAll();
      await done(tx);
      entries = keysReq.result.map((k, i) => [
        k as string,
        valuesReq.result[i],
      ]);
    }
  } finally {
    oldDb.close();
  }
  const kv = entries.filter(([k]) => k !== 'querySubs');
  const blob = entries.find(([k]) => k === 'querySubs')?.[1];
  const subs = (typeof blob === 'string' ? JSON.parse(blob) : blob) ?? {};
  const querySubs: Array<[string, any]> = [];
  const objects: Record<string, ObjectMeta> = {};
  for (const [hash, v] of Object.entries(subs)) {
    const value = typeof v === 'string' ? JSON.parse(v) : v;
    querySubs.push([hash, value]);
    if (value?.lastAccessed) {
      objects[hash] = {
        createdAt: value.lastAccessed,
        updatedAt: value.lastAccessed,
        size: value.result?.store?.triples?.length ?? 0,
      };
    }
  }
  if (kv.length) await mergeChunk(db, 'kv', kv);
  if (querySubs.length) {
    await mergeChunk(db, 'querySubs', [[META_KEY, { objects }], ...querySubs]);
  }
  return true;
}

// A field of the new kv store's meta record, set once version 5 needs no
// more looking for. Only set on a meta record that exists (the SDK writes it
// on its first save), so a store nothing was saved in yet stays without keys.
const V5_DONE = 'oldVersion5Done';

async function markV5Done(db: IDBDatabase): Promise<void> {
  const tx = db.transaction('kv', 'readwrite');
  const store = tx.objectStore('kv');
  const req = store.get(META_KEY);
  req.onsuccess = () => {
    if (req.result) store.put({ ...req.result, [V5_DONE]: true }, META_KEY);
  };
  await done(tx);
}

async function isV5Done(db: IDBDatabase): Promise<boolean> {
  const tx = db.transaction('kv', 'readonly');
  const req = tx.objectStore('kv').get(META_KEY);
  await done(tx);
  return !!req.result?.[V5_DONE];
}

// An old database is deleted only after every entry of it was moved
// (moveOldDb resolved its version, moveV5 resolved true). One that could not
// be opened or read is kept for the next load.
async function moveOldDbs(appId: string, db: IDBDatabase): Promise<void> {
  const v6 = oldDbName(appId, 6);
  const v5 = oldDbName(appId, 5);
  if (await dbExists(v6)) {
    const moved = await moveOldDb(v6, db);
    if (moved) {
      // The old client moved version 5 into version 6 when it created it;
      // what that upgrade did not carry is merged too (copied where
      // missing). Deleted only after every entry was read and copied; the
      // delete is not waited for, as a tab of the old client may still hold
      // it open. One that cannot be read is kept and looked for again.
      try {
        if (!(await dbExists(v5)) || (await moveV5(v5, db))) {
          await markV5Done(db);
          indexedDB.deleteDatabase(v5);
        }
      } catch (e) {
        logErrorCb('Could not move the version 5 database. It is kept.')(e);
      }
      // Deleted only after every entry was read and copied.
      deleteIfUnused(v6, moved);
    }
  } else if (!(await isV5Done(db))) {
    if (await dbExists(v5)) {
      if (!(await moveV5(v5, db))) return;
      // Deleted only after every entry was read and copied.
      indexedDB.deleteDatabase(v5);
    }
    await markV5Done(db);
  }
}

// We create many IndexedDBStorage instances that talk to the same
// underlying db, but we only get one `onupgradeneeded` event. This holds
// the upgrade promises so that we wait until upgrade finishes before
// we start writing.
const upgradePromises = new Map();

export default class IndexedDBStorage extends StoreInterface {
  dbName: string;
  _storeName: StoreInterfaceStoreName;
  _appId: string;
  _prefix: string;
  _dbPromise: Promise<IDBDatabase>;

  constructor(appId: string, storeName: StoreInterfaceStoreName) {
    super(appId, storeName);
    this.dbName = `sidekick_${appId}_${version}`;
    this._storeName = storeName;
    this._appId = appId;
    this._dbPromise = this._init();
    void this._dbPromise.catch(() => {});
  }

  _init(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not available in this environment'));
        return;
      }
      let upgradeFailed = false;
      const request = indexedDB.open(this.dbName, 1);

      request.onerror = (event) => {
        reject(request.error ?? event);
      };

      request.onsuccess = (event) => {
        if (upgradeFailed) {
          return;
        }
        const target = event.target as IDBOpenDBRequest;
        const db = target?.result;
        if (!db) {
          reject(
            target?.error ??
              new Error('IndexedDB open succeeded without a database instance'),
          );
          return;
        }
        // Browsers can close IndexedDB connections unexpectedly
        // (e.g. backgrounded tabs, memory pressure, version changes from
        // other tabs). Re-init so the next operation gets a fresh connection.
        db.onclose = () => {
          this._dbPromise = this._init();
          void this._dbPromise.catch(() => {});
        };
        db.onversionchange = () => {
          db.close();
        };
        // SidekickDB: the first connection of a page moves the old
        // databases (moveOldDbs); every connection waits for it.
        let p = upgradePromises.get(this.dbName);
        if (!p) {
          p = moveOldDbs(this._appId, db).catch((e) => {
            logErrorCb(
              'Could not move the data from the old database. It is kept and moved on the next page load.',
            )(e);
          });
          upgradePromises.set(this.dbName, p);
        }
        p.then(() => resolve(db)).catch(() => resolve(db));
      };

      request.onupgradeneeded = (event) => {
        if (!this._upgradeStore(event)) {
          upgradeFailed = true;
          const target = event.target as IDBOpenDBRequest | null;
          target?.transaction?.abort();
          reject(
            target?.error ??
              new Error('IndexedDB open succeeded without a database instance'),
          );
        }
      };
    });
  }

  _upgradeStore(event: IDBVersionChangeEvent): boolean {
    const target = event.target as IDBOpenDBRequest;
    const db = target?.result;
    if (!db?.objectStoreNames) {
      return false;
    }
    for (const storeName of storeNames) {
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName);
      }
    }
    return true;
  }

  // Browsers can close IndexedDB connections unexpectedly (backgrounded tabs,
  // memory pressure, cross-tab version changes, etc.), causing
  // `db.transaction()` to throw InvalidStateError. This helper catches that
  // error and retries once with a fresh connection.
  async _withRetry<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
    try {
      const db = await this._dbPromise;
      return await fn(db);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'InvalidStateError') {
        this._dbPromise = this._init();
        const db = await this._dbPromise;
        return await fn(db);
      }
      throw e;
    }
  }

  async getItem(k: string): Promise<any> {
    return this._withRetry((db) => {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([this._storeName], 'readonly');
        const objectStore = transaction.objectStore(this._storeName);
        const request = objectStore.get(k);
        request.onerror = () => {
          reject(request.error);
        };
        request.onsuccess = () => {
          if (request.result) {
            resolve(request.result);
          } else {
            resolve(null);
          }
        };
      });
    });
  }

  async setItem(k: string, v: any): Promise<void> {
    return this._withRetry((db) => {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([this._storeName], 'readwrite');
        const objectStore = transaction.objectStore(this._storeName);
        objectStore.put(v, k);

        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
        transaction.commit?.();
      });
    });
  }

  async multiSet(keyValuePairs: Array<[string, any]>): Promise<void> {
    return this._withRetry((db) => {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([this._storeName], 'readwrite');
        const objectStore = transaction.objectStore(this._storeName);
        for (const [k, v] of keyValuePairs) {
          objectStore.put(v, k);
        }

        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
        transaction.commit?.();
      });
    });
  }

  async removeItem(k: string): Promise<void> {
    return this._withRetry((db) => {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([this._storeName], 'readwrite');
        const objectStore = transaction.objectStore(this._storeName);
        objectStore.delete(k);

        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
        transaction.commit?.();
      });
    });
  }

  async getAllKeys(): Promise<string[]> {
    return this._withRetry((db) => {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([this._storeName], 'readonly');
        const objectStore = transaction.objectStore(this._storeName);
        const request = objectStore.getAllKeys();
        request.onerror = () => {
          reject(request.error);
        };
        request.onsuccess = () => {
          resolve(request.result.filter((x) => typeof x === 'string'));
        };
      });
    });
  }
}
