import {
  moveStore,
  StoreInterface,
  StoreInterfaceStoreName,
} from '@sidekickdb/core';
import { deleteDatabaseAsync } from 'expo-sqlite';
import { SQLiteStorage } from 'expo-sqlite/kv-store';

function asMoveSource(store: SQLiteStorage) {
  return {
    getAllKeys: () => store.getAllKeysAsync(),
    getRaw: (k: string) => store.getItemAsync(k),
  };
}

// SidekickDB: one-time migration of the database stored under the old name
// (moveStore in @sidekickdb/core says how it merges), looked for on every
// start. Opening it creates the file when there is none; an empty one is
// deleted again.
async function moveOldStore(
  storeName: StoreInterfaceStoreName,
  store: SQLiteStorage,
  oldName: string,
): Promise<void> {
  const old = new SQLiteStorage(oldName);
  await moveStore(
    storeName,
    asMoveSource(old),
    {
      ...asMoveSource(store),
      multiSet: (pairs) =>
        store.multiSet(pairs.map(([k, v]) => [k, JSON.stringify(v)])),
    },
    // Deleted only after every key was read and copied, or was unparseable
    // JSON (moveStore). Emptied first, so a file whose delete fails holds
    // nothing to merge again.
    async () => {
      await old.clearAsync();
      await old.closeAsync();
      await deleteDatabaseAsync(oldName);
    },
  );
}

export default class Store extends StoreInterface {
  _store: SQLiteStorage;
  _moved: Promise<void>;
  constructor(appId: string, storeName: StoreInterfaceStoreName) {
    super(appId, storeName);
    this._store = new SQLiteStorage(`sidekick-${appId}-${storeName}`);
    const oldStoreName = `instant-${appId}-${storeName}`;
    this._moved = moveOldStore(storeName, this._store, oldStoreName);
  }

  async getItem(k: string) {
    await this._moved;
    const item = await this._store.getItemAsync(k);
    if (item === null) {
      return null;
    }
    return JSON.parse(item);
  }

  async setItem(k: string, v: any) {
    await this._moved;
    await this._store.setItemAsync(k, JSON.stringify(v));
  }

  async multiSet(keyValuePairs: Array<[string, any]>) {
    await this._moved;
    await this._store.multiSet(
      keyValuePairs.map(([k, v]) => [k, JSON.stringify(v)]),
    );
  }

  async removeItem(k: string) {
    await this._moved;
    await this._store.removeItemAsync(k);
  }

  async getAllKeys() {
    await this._moved;
    return this._store.getAllKeysAsync();
  }
}
