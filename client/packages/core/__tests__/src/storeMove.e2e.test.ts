// SidekickDB: a browser that ran the previous release (data under the old
// IndexedDB name) opens the app on this release.
import { expect } from 'vitest';
import { i, id, init, weakHash, type StoreInterfaceStoreName } from '../../src';
import { apiUrl, makeE2ETest } from './utils/e2e';

const OLD = 'ins' + 'tant';
const schema = i.schema({
  entities: { todos: i.entity({ title: i.string() }) },
});
const test = makeE2ETest({ schema });
const websocketURI = `${apiUrl.replace(/^http/, 'ws')}/runtime/session`;

// The previous release's IndexedDBStorage, reduced to what it writes: one
// database `<old name>_<appId>_6` with the stores kv, querySubs and syncSubs.
class PreviousReleaseStorage {
  db: Promise<IDBDatabase>;
  constructor(
    appId: string,
    private storeName: StoreInterfaceStoreName,
  ) {
    this.db = new Promise((resolve, reject) => {
      const open = indexedDB.open(`${OLD}_${appId}_6`, 1);
      open.onupgradeneeded = () => {
        for (const s of ['kv', 'querySubs', 'syncSubs']) {
          open.result.createObjectStore(s);
        }
      };
      open.onsuccess = () => {
        open.result.onversionchange = () => open.result.close();
        resolve(open.result);
      };
      open.onerror = () => reject(open.error);
    });
  }
  async run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => any) {
    const tx = (await this.db).transaction(this.storeName, mode);
    const req = f(tx.objectStore(this.storeName));
    await new Promise((resolve) => (tx.oncomplete = resolve));
    return req?.result as T;
  }
  getItem(k: string) {
    return this.run('readonly', (s) => s.get(k)).then((v) => v ?? null);
  }
  multiSet(pairs: Array<[string, any]>) {
    return this.run<void>('readwrite', (s) => {
      for (const [k, v] of pairs) s.put(v, k);
    });
  }
  removeItem(k: string) {
    return this.run<void>('readwrite', (s) => s.delete(k));
  }
  getAllKeys() {
    return this.run<string[]>('readonly', (s) => s.getAllKeys());
  }
}

async function createApp(title: string, signal: AbortSignal) {
  const response = await fetch(`${apiUrl}/dash/apps/ephemeral`, {
    body: JSON.stringify({ title, schema }),
    headers: { 'Content-Type': 'application/json' },
    method: 'POST',
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()).app;
}

// What the server has, asked with the app's admin token.
async function serverTitles(app: any): Promise<string[]> {
  const response = await fetch(`${apiUrl}/admin/query?app_id=${app.id}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'app-id': app.id,
      authorization: `Bearer ${app['admin-token']}`,
    },
    body: JSON.stringify({ query: { todos: {} } }),
  });
  const { todos } = await response.json();
  return todos.map((t: any) => t.title).sort();
}

function titles(db: any): Promise<string[]> {
  return new Promise((resolve) => {
    const unsub = db.subscribeQuery({ todos: {} }, (res: any) => {
      if (res.data) {
        unsub();
        resolve(res.data.todos.map((t: any) => t.title).sort());
      }
    });
  });
}

test('cached data and a pending transaction survive the upgrade', async ({
  task,
  signal,
}) => {
  const app = await createApp(`e2e-${task.id}`, signal);
  const config = { appId: app.id, apiURI: apiUrl, schema, devtool: false };
  const q = { todos: {} };

  // Previous release: online, one todo synced, one transaction not sent yet
  // when the tab closed.
  const before = init(
    { ...config, websocketURI, __extraDedupeKey: 'previous-release' } as any,
    PreviousReleaseStorage,
  );
  before.subscribeQuery(q, () => {});
  await before.transact(before.tx.todos[id()].update({ title: 'synced' }));
  await expect.poll(() => titles(before)).toEqual(['synced']);
  (before._reactor as any)._sendMutation = () => {};
  void before.transact(before.tx.todos[id()].update({ title: 'pending' }));
  await before._reactor.kv.flush();
  await before._reactor.querySubs.flush();
  before.shutdown();
  const appDbs = async () =>
    (await indexedDB.databases())
      .map((d) => d.name)
      .filter((n) => n?.includes(app.id));
  expect(await appDbs()).toEqual([`${OLD}_${app.id}_6`]);

  // This release, without a connection: the cached result, with the pending
  // transaction applied, is read from the moved database.
  const offline = init({
    ...config,
    websocketURI: 'ws://localhost:9/runtime/session',
  });
  const reactor: any = offline._reactor;
  reactor.subscribeQuery(q, () => {});
  await reactor.kv.waitForKeyToLoad('pendingMutations');
  await reactor.querySubs.waitForKeyToLoad(weakHash(q));
  const cached = reactor.dataForQuery(weakHash(q));
  expect(cached.data.data.todos.map((t: any) => t.title).sort()).toEqual([
    'pending',
    'synced',
  ]);
  await expect.poll(appDbs).toEqual([`sidekick_${app.id}_6`]);
  offline.shutdown();

  // Back online: the pending transaction reaches the server.
  const online = init({ ...config, websocketURI });
  await expect
    .poll(() => serverTitles(app), { timeout: 20_000 })
    .toEqual(['pending', 'synced']);
  online.shutdown();
}, 60_000);
