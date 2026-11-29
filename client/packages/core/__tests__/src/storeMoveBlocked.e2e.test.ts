// SidekickDB: the move of the old IndexedDB databases in a real browser, when
// a tab of an earlier release holds an old database open. Needs no server.
import { expect, test } from 'vitest';

const OLD = 'ins' + 'tant';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Writes a database and, with keepOpen, keeps the connection without an
// onversionchange handler, as release 2.0.0 does with the version 5
// database after upgrading it.
async function writeDb(
  name: string,
  contents: Record<string, Record<string, any>>,
  keepOpen = false,
) {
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
  if (!keepOpen) db.close();
  return db;
}

const oldDbs = async (appId: string) =>
  (await indexedDB.databases())
    .map((d) => d.name)
    .filter((n) => n?.startsWith(OLD) && n.includes(appId));

// A new page load: a fresh copy of the module, so the move runs again.
let loads = 0;
async function load(appId: string) {
  const { default: IDB } = await import(
    /* @vite-ignore */ `../../src/IndexedDBStorage.ts?load=${++loads}`
  );
  const stores = Object.fromEntries(
    ['kv', 'querySubs', 'syncSubs'].map((n) => [n, new IDB(appId, n)]),
  );
  const started = Date.now();
  await Promise.all(Object.values(stores).map((s: any) => s._dbPromise));
  return { stores: stores as Record<string, any>, ms: Date.now() - started };
}

test('a tab holding the version 5 database open does not hold up later loads', async () => {
  const appId = crypto.randomUUID();
  const v5 = await writeDb(
    `${OLD}_${appId}_5`,
    { kv: { currentUser: { id: 'u5' } } },
    true,
  );
  const pending = [['ev1', { op: 'transact', order: 1 }]];
  await writeDb(`${OLD}_${appId}_6`, {
    kv: { pendingMutations: pending, currentUser: { id: 'u1' } },
    querySubs: Object.fromEntries(
      Array.from({ length: 250 }, (_, i) => [`h${i}`, { q: i }]),
    ),
    syncSubs: {},
  });

  const first = await load(appId);
  expect(await first.stores.kv.getItem('currentUser')).toEqual({ id: 'u1' });
  const cached = await first.stores.querySubs.getAllKeys();
  expect(cached.filter((k: string) => k !== '__meta')).toHaveLength(250);
  await expect.poll(() => oldDbs(appId)).toEqual([`${OLD}_${appId}_5`]);

  const second = await load(appId);
  expect(second.ms).toBeLessThan(1000);
  expect(await second.stores.kv.getItem('pendingMutations')).toEqual(pending);

  // The queued delete finishes once the old tab lets go.
  v5.close();
  await expect.poll(() => oldDbs(appId)).toEqual([]);
}, 30_000);

test('an old database whose open never answers is left alone after the bound', async () => {
  const appId = crypto.randomUUID();
  const name = `${OLD}_${appId}_6`;
  const holder = await writeDb(
    name,
    { kv: { currentUser: { id: 'u1' } }, querySubs: {}, syncSubs: {} },
    true,
  );
  // Another tab's delete, blocked by `holder`: opens of the name queue
  // behind it and get no event.
  indexedDB.deleteDatabase(name);

  const { stores, ms } = await load(appId);
  expect(ms).toBeGreaterThanOrEqual(1900);
  expect(ms).toBeLessThan(4000);
  expect(await stores.kv.getItem('currentUser')).toBeNull();
  holder.close();
}, 30_000);

test('a tab that never lets go and writes after the move keeps its write', async () => {
  const appId = crypto.randomUUID();
  const name = `${OLD}_${appId}_6`;
  const pending = [['ev1', { op: 'transact', order: 1 }]];
  const holder = await writeDb(
    name,
    { kv: { pendingMutations: pending }, querySubs: {}, syncSubs: {} },
    true,
  );

  await load(appId);
  // After the move the old tab writes an offline transaction, then closes.
  const later = [['ev2', { op: 'transact', order: 2 }]];
  const tx = holder.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(later, 'pendingMutations');
  await new Promise((resolve) => (tx.oncomplete = resolve));
  holder.close();

  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(await oldDbs(appId)).toEqual([name]);
  const next = await load(appId);
  expect(await next.stores.kv.getItem('pendingMutations')).toEqual([
    ...pending,
    ...later,
  ]);
  await expect.poll(() => oldDbs(appId)).toEqual([]);
}, 30_000);
