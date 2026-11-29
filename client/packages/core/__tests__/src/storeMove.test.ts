// SidekickDB: the move of the data older clients stored under the old
// database name (IndexedDBStorage.ts, storeMove.ts).
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { randomUUID } from 'crypto';

import Reactor, { COOKIE_SYNC_LAST_UPDATED_KEY } from '../../src/Reactor';
import * as instatx from '../../src/instatx';
import { entriesToMove, moveStore } from '../../src/storeMove';
import zenecaAttrs from './data/zeneca/attrs.json';

const OLD = 'ins' + 'tant';
const oldName = (appId: string, v = 6) => `${OLD}_${appId}_${v}`;
const newName = (appId: string) => `sidekick_${appId}_6`;
const stores = ['kv', 'querySubs', 'syncSubs'];

type Contents = Record<string, Record<string, any>>;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Writes a database the way the previous release did: same stores, same
// records, only the name differs.
async function writeDb(name: string, contents: Contents) {
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => {
    for (const s of Object.keys(contents)) open.result.createObjectStore(s);
  };
  const db = await request(open);
  const tx = db.transaction(Object.keys(contents), 'readwrite');
  for (const [s, values] of Object.entries(contents)) {
    for (const [k, v] of Object.entries(values)) tx.objectStore(s).put(v, k);
  }
  await new Promise((resolve) => (tx.oncomplete = resolve));
  db.close();
}

async function dbNames(): Promise<string[]> {
  return (await indexedDB.databases()).map((d) => d.name!).sort();
}

async function readDb(name: string): Promise<Contents> {
  const db = await request(indexedDB.open(name));
  const out: Contents = {};
  for (const s of db.objectStoreNames) {
    out[s] = {};
    const tx = db.transaction(s, 'readonly');
    const keys = await request(tx.objectStore(s).getAllKeys());
    for (const k of keys) {
      out[s][k as string] = await request(
        db.transaction(s, 'readonly').objectStore(s).get(k),
      );
    }
  }
  db.close();
  return out;
}

// A new page load: a fresh copy of the module, so the move runs again.
async function freshStorage() {
  vi.resetModules();
  return (await import('../../src/IndexedDBStorage')).default;
}

async function openAll(appId: string) {
  const IDB = await freshStorage();
  const s = Object.fromEntries(
    stores.map((n) => [n, new IDB(appId, n as any)]),
  );
  await Promise.all(Object.values(s).map((x: any) => x._dbPromise));
  return s as Record<string, InstanceType<typeof IDB>>;
}

const mutation = (n: number) => ({
  op: 'transact',
  'tx-steps': [['add-triple', `e${n}`, 'a', n]],
  created: n,
  order: n,
});

function oldContents(): Contents {
  return {
    kv: {
      pendingMutations: [['ev1', mutation(1)]],
      currentUser: { id: 'u1', refresh_token: 't1' },
      [COOKIE_SYNC_LAST_UPDATED_KEY]: '2026-11-28T00:00:00.000Z',
      __meta: {
        objects: {
          pendingMutations: { createdAt: 1, updatedAt: 1, size: 1 },
          currentUser: { createdAt: 2, updatedAt: 2, size: 1 },
        },
      },
    },
    querySubs: {
      h1: { q: { todos: {} }, result: { store: { triples: [] } } },
      __meta: { objects: { h1: { createdAt: 3, updatedAt: 3, size: 0 } } },
    },
    syncSubs: { s1: { id: 's1' } },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('moving the old IndexedDB database', () => {
  test('copies every store, then deletes the old database', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());

    const s = await openAll(appId);

    expect(await s.kv.getItem('pendingMutations')).toEqual([
      ['ev1', mutation(1)],
    ]);
    expect(await s.kv.getItem('currentUser')).toEqual({
      id: 'u1',
      refresh_token: 't1',
    });
    expect(await s.querySubs.getItem('h1')).toEqual(oldContents().querySubs.h1);
    expect(await s.syncSubs.getItem('s1')).toEqual({ id: 's1' });
    // Not copied, so the auth cookie is synced under its new name.
    expect(await s.kv.getItem(COOKIE_SYNC_LAST_UPDATED_KEY)).toBeNull();
    expect((await s.kv.getItem('__meta')).objects).toEqual(
      oldContents().kv.__meta.objects,
    );
    expect((await s.syncSubs.getItem('__meta')).objects).toHaveProperty('s1');
    expect(await dbNames()).not.toContain(oldName(appId));
    expect(await dbNames()).toContain(newName(appId));
  });

  test('a pending transaction from the old database is sent', async () => {
    const appId = randomUUID();
    // The previous release's IndexedDBStorage, reduced to what it writes.
    class OldNameStorage {
      db: Promise<IDBDatabase>;
      constructor(
        appId: string,
        private storeName: string,
      ) {
        const open = indexedDB.open(oldName(appId), 1);
        open.onupgradeneeded = () => {
          for (const s of stores) open.result.createObjectStore(s);
        };
        this.db = request(open).then((db) => {
          db.onversionchange = () => db.close();
          return db;
        });
      }
      async run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => any) {
        const tx = (await this.db).transaction(this.storeName, mode);
        const result = f(tx.objectStore(this.storeName));
        await new Promise((resolve) => (tx.oncomplete = resolve));
        return result?.result as T;
      }
      getItem(k: string) {
        return this.run('readonly', (s) => s.get(k)).then((v) => v ?? null);
      }
      multiSet(pairs: Array<[string, any]>) {
        return this.run('readwrite', (s) => {
          for (const [k, v] of pairs) s.put(v, k);
        });
      }
      removeItem(k: string) {
        return this.run('readwrite', (s) => s.delete(k));
      }
      getAllKeys() {
        return this.run<string[]>('readonly', (s) => s.getAllKeys());
      }
    }
    const before = new Reactor({ appId });
    before._initStorage(OldNameStorage);
    before._setAttrs(zenecaAttrs);
    await before.kv.waitForKeyToLoad('pendingMutations');
    before.pushTx([
      instatx.tx.users['ce942051-2d74-404a-9c7d-4aa3f2d54ae4'].update({
        handle: 'joe2',
      }),
    ]);
    await before.kv.flush();
    const [eventId] = before._pendingMutations().keys();
    expect(
      (await readDb(oldName(appId))).kv.pendingMutations.map(([k]) => k),
    ).toEqual([eventId]);

    const after = new Reactor({ appId });
    const sent = vi.spyOn(after, '_sendMutation');
    after._initStorage(await freshStorage());
    after._setAttrs(zenecaAttrs);
    await after.kv.waitForKeyToLoad('pendingMutations');

    expect(after._pendingMutations().has(eventId)).toBe(true);
    expect(sent).toHaveBeenCalledWith(eventId, expect.anything());
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('a move that fails (for example over quota) keeps the old database', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    const transaction = IDBDatabase.prototype.transaction;
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      names,
      mode,
      ...rest
    ) {
      if (this.name === newName(appId) && mode === 'readwrite') {
        throw new DOMException('quota', 'QuotaExceededError');
      }
      return transaction.call(this, names, mode, ...rest);
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const s = await openAll(appId);

    expect(await s.kv.getItem('currentUser')).toBeNull();
    expect(error).toHaveBeenCalled();
    expect(await readDb(oldName(appId))).toEqual(oldContents());

    vi.mocked(IDBDatabase.prototype.transaction).mockRestore();
    const next = await openAll(appId);
    expect(await next.kv.getItem('pendingMutations')).toEqual([
      ['ev1', mutation(1)],
    ]);
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('a move interrupted before the delete is finished on the next load', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    const deleteDatabase = indexedDB.deleteDatabase.bind(indexedDB);
    vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation((name) => {
      if (name !== oldName(appId)) return deleteDatabase(name);
      const req = {} as IDBOpenDBRequest;
      setTimeout(() => req.onerror?.(new Event('error')));
      return req;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const s = await openAll(appId);
    expect(await dbNames()).toContain(oldName(appId));
    // Newer data written under the new name after the copy.
    await s.kv.multiSet([['currentUser', { id: 'u2' }]]);

    vi.mocked(indexedDB.deleteDatabase).mockRestore();
    const next = await openAll(appId);
    expect(await next.kv.getItem('currentUser')).toEqual({ id: 'u2' });
    expect(await next.kv.getItem('pendingMutations')).toEqual([
      ['ev1', mutation(1)],
    ]);
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('two tabs moving at once copy the data once', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    const A = await freshStorage();
    const B = await freshStorage();

    const [a, b] = [new A(appId, 'kv'), new B(appId, 'kv')];
    await Promise.all([a._dbPromise, b._dbPromise]);

    for (const s of [a, b]) {
      expect(await s.getItem('pendingMutations')).toEqual([
        ['ev1', mutation(1)],
      ]);
    }
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('an old database written again by an older tab, or after a downgrade, is merged', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    await openAll(appId);

    // An older client opens the old name again and writes to it.
    await writeDb(oldName(appId), {
      kv: {
        pendingMutations: [
          ['ev1', mutation(1)],
          ['ev2', mutation(2)],
        ],
        currentUser: { id: 'from-older-tab' },
      },
      querySubs: { h2: { q: { goals: {} } } },
      syncSubs: {},
    });

    const s = await openAll(appId);
    expect(await s.kv.getItem('pendingMutations')).toEqual([
      ['ev1', mutation(1)],
      ['ev2', mutation(2)],
    ]);
    expect(await s.kv.getItem('currentUser')).toEqual({
      id: 'u1',
      refresh_token: 't1',
    });
    expect(await s.querySubs.getItem('h1')).toBeTruthy();
    expect(await s.querySubs.getItem('h2')).toEqual({ q: { goals: {} } });
    expect((await s.querySubs.getItem('__meta')).objects).toHaveProperty('h2');
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('moves a version 5 database and deletes it', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId, 5), {
      kv: { currentUser: { id: 'u5' }, querySubs: {} },
    });

    const s = await openAll(appId);

    expect(await s.kv.getItem('currentUser')).toEqual({ id: 'u5' });
    expect(await dbNames()).not.toContain(oldName(appId, 5));
  });

  test('deletes a version 5 database next to version 6, which was moved from it', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId, 5), { kv: { currentUser: { id: 'u5' } } });
    await writeDb(oldName(appId), oldContents());

    const s = await openAll(appId);

    expect(await s.kv.getItem('currentUser')).toEqual({
      id: 'u1',
      refresh_token: 't1',
    });
    await vi.waitFor(async () => {
      const names = await dbNames();
      expect(names).not.toContain(oldName(appId));
      expect(names).not.toContain(oldName(appId, 5));
    });
  });

  test('works where indexedDB.databases() is missing or fails', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    vi.spyOn(indexedDB, 'databases').mockRejectedValue(new Error('private'));

    const s = await openAll(appId);
    vi.mocked(indexedDB.databases).mockRestore();

    expect(await s.syncSubs.getItem('s1')).toEqual({ id: 's1' });
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('creates nothing under the old name when there is none', async () => {
    const appId = randomUUID();
    vi.spyOn(indexedDB, 'databases').mockRejectedValue(new Error('private'));

    await openAll(appId);
    vi.mocked(indexedDB.databases).mockRestore();

    const names = await dbNames();
    expect(names).toContain(newName(appId));
    expect(names.filter((n) => n.includes(appId))).toEqual([newName(appId)]);
  });
});

describe('moving the old IndexedDB database: failures and bounds', () => {
  // A request that never fires an event, like an open or delete queued
  // behind a connection another tab holds.
  const silentRequest = () => ({}) as IDBOpenDBRequest;

  function failFirstOpen(name: string, how: 'error' | 'silent') {
    const open = indexedDB.open.bind(indexedDB);
    let failed = false;
    return vi.spyOn(indexedDB, 'open').mockImplementation((n, v) => {
      if (n !== name || failed) return open(n, v);
      failed = true;
      if (how === 'silent') return silentRequest();
      const req = {} as IDBOpenDBRequest & { error: DOMException };
      req.error = new DOMException('backing store', 'UnknownError');
      setTimeout(() => req.onerror?.(new Event('error')));
      return req;
    });
  }

  test('an old database that exists but cannot be opened is kept, not deleted', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    failFirstOpen(oldName(appId), 'error');
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const s = await openAll(appId);

    expect(await s.kv.getItem('currentUser')).toBeNull();
    expect(await readDb(oldName(appId))).toEqual(oldContents());

    vi.mocked(indexedDB.open).mockRestore();
    const next = await openAll(appId);
    expect(await next.kv.getItem('currentUser')).toEqual({
      id: 'u1',
      refresh_token: 't1',
    });
    expect(await dbNames()).not.toContain(oldName(appId));
  });

  test('an open with no answer gives up after the bound and keeps the old database', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId), oldContents());
    failFirstOpen(oldName(appId), 'silent');
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const started = Date.now();
    const s = await openAll(appId);
    const waited = Date.now() - started;

    expect(waited).toBeGreaterThanOrEqual(1900);
    expect(waited).toBeLessThan(4000);
    expect(await s.kv.getItem('currentUser')).toBeNull();
    expect(await readDb(oldName(appId))).toEqual(oldContents());
  }, 10_000);

  test('a delete with no answer does not hold up the start, and the old database is empty', async () => {
    const appId = randomUUID();
    await writeDb(oldName(appId, 5), { kv: { currentUser: { id: 'u5' } } });
    await writeDb(oldName(appId), oldContents());
    const deleteDatabase = indexedDB.deleteDatabase.bind(indexedDB);
    vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation((name) =>
      name.startsWith(OLD) ? silentRequest() : deleteDatabase(name),
    );

    const started = Date.now();
    const s = await openAll(appId);
    expect(Date.now() - started).toBeLessThan(4000);
    expect(await s.kv.getItem('pendingMutations')).toEqual([
      ['ev1', mutation(1)],
    ]);
    // What was moved is gone from the old database; only meta records stay.
    const left = await readDb(oldName(appId));
    for (const store of stores) {
      expect(
        Object.keys(left[store] ?? {}).filter((k) => k !== '__meta'),
      ).toEqual([]);
    }

    // The transaction is acknowledged under the new name. The surviving old
    // database cannot bring it back.
    await s.kv.multiSet([['pendingMutations', []]]);
    vi.mocked(indexedDB.deleteDatabase).mockRestore();
    const next = await openAll(appId);
    expect(await next.kv.getItem('pendingMutations')).toEqual([]);
    expect(await dbNames()).not.toContain(oldName(appId));
  }, 15_000);

  test('a large cache moves in chunks, and a move that stops goes on next load', async () => {
    const appId = randomUUID();
    const querySubs: Record<string, any> = {};
    for (let n = 0; n < 250; n++) querySubs[`h${n}`] = { q: n };
    await writeDb(oldName(appId), { ...oldContents(), querySubs });
    const transaction = IDBDatabase.prototype.transaction;
    let writes = 0;
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      names,
      mode,
      ...rest
    ) {
      if (
        this.name === newName(appId) &&
        mode === 'readwrite' &&
        names === 'querySubs' &&
        ++writes === 2
      ) {
        throw new DOMException('quota', 'QuotaExceededError');
      }
      return transaction.call(this, names, mode, ...rest);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const s = await openAll(appId);
    // kv moved first; one chunk of the cache moved before the failure.
    expect(await s.kv.getItem('pendingMutations')).toEqual([
      ['ev1', mutation(1)],
    ]);
    const moved = (await s.querySubs.getAllKeys()).filter(
      (k) => k !== '__meta',
    );
    expect(moved).toHaveLength(100);
    expect(await dbNames()).toContain(oldName(appId));

    vi.mocked(IDBDatabase.prototype.transaction).mockRestore();
    const next = await openAll(appId);
    const all = (await next.querySubs.getAllKeys()).filter(
      (k) => k !== '__meta',
    );
    expect(all).toHaveLength(250);
    expect(
      Object.keys((await next.querySubs.getItem('__meta')).objects),
    ).toHaveLength(250);
    expect(await dbNames()).not.toContain(oldName(appId));
  });
});

describe('entriesToMove', () => {
  test('keeps the new value of a key both stores have', () => {
    expect(
      entriesToMove(
        'kv',
        [['currentUser', 'old']],
        new Set(['currentUser']),
        () => 'new',
      ),
    ).toEqual([]);
  });

  test('joins pending transactions, the new entry winning', () => {
    const writes = entriesToMove(
      'kv',
      [
        [
          'pendingMutations',
          JSON.stringify([
            ['a', 'old a'],
            ['b', 'old b'],
          ]),
        ],
      ],
      new Set(['pendingMutations']),
      () => [['a', 'new a']],
    );
    expect(writes).toEqual([
      [
        'pendingMutations',
        [
          ['a', 'new a'],
          ['b', 'old b'],
        ],
      ],
    ]);
  });

  test('pending transactions are only a kv key', () => {
    expect(
      entriesToMove(
        'querySubs',
        [['pendingMutations', [['b', 1]]]],
        new Set(['pendingMutations']),
        () => [],
      ),
    ).toEqual([]);
  });
});

describe('moveStore', () => {
  const memoryStore = (entries: Record<string, any>) => ({
    entries,
    async getAllKeys() {
      return Object.keys(this.entries);
    },
    async getItem(k: string) {
      return this.entries[k] ?? null;
    },
    async multiSet(pairs: Array<[string, any]>) {
      for (const [k, v] of pairs) this.entries[k] = v;
    },
  });

  test('copies, then removes the old store', async () => {
    const from = memoryStore({ currentUser: 'u1' });
    const to = memoryStore({});
    const removeFrom = vi.fn(async () => {});
    await moveStore('kv', from, to, removeFrom);
    expect(to.entries.currentUser).toBe('u1');
    expect(removeFrom).toHaveBeenCalled();
  });

  test('keeps the old store when the copy fails, and does not throw', async () => {
    const from = memoryStore({ currentUser: 'u1' });
    const to = memoryStore({});
    to.multiSet = async () => {
      throw new Error('quota');
    };
    const removeFrom = vi.fn(async () => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await moveStore('kv', from, to, removeFrom);
    expect(removeFrom).not.toHaveBeenCalled();
  });
});
