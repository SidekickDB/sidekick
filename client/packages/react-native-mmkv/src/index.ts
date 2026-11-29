import {
  moveStore,
  StoreInterface,
  StoreInterfaceStoreName,
} from '@sidekickdb/core';
import { createMMKV, deleteMMKV, existsMMKV, MMKV } from 'react-native-mmkv';

function open(id: string): MMKV {
  return createMMKV({
    id,
    readOnly: false,
    mode: 'multi-process',
  });
}

function asMoveSource(store: MMKV) {
  return {
    async getAllKeys() {
      return store.getAllKeys();
    },
    async getRaw(k: string) {
      return store.getString(k) ?? null;
    },
  };
}

export default class Store extends StoreInterface {
  _store: MMKV;
  _moved: Promise<void>;
  constructor(appId: string, storeName: StoreInterfaceStoreName) {
    super(appId, storeName);
    this._store = open(`sidekick-${appId}-${storeName}`);
    // SidekickDB: one-time migration of the instance stored under the old
    // name (moveStore in @sidekickdb/core says how it merges).
    const oldId = `instant-${appId}-${storeName}`;
    const old = existsMMKV(oldId) ? open(oldId) : null;
    this._moved = moveStore(
      storeName,
      old && asMoveSource(old),
      {
        ...asMoveSource(this._store),
        multiSet: async (pairs) => {
          for (const [k, v] of pairs) this._store.set(k, JSON.stringify(v));
        },
      },
      // Deleted only after every key was read and copied, or was unparseable
      // JSON (moveStore).
      async () => {
        old?.clearAll();
        deleteMMKV(oldId);
      },
    );
  }

  async getItem(k: string) {
    await this._moved;
    const item = this._store.getString(k);
    if (item) {
      return JSON.parse(item);
    }
    return null;
  }

  async setItem(k: string, v: any) {
    await this._moved;
    this._store.set(k, JSON.stringify(v));
  }

  async multiSet(keyValuePairs: Array<[string, any]>) {
    for (const [k, v] of keyValuePairs) {
      await this.setItem(k, v);
    }
  }

  async removeItem(k: string) {
    await this._moved;
    this._store.remove(k);
  }

  async getAllKeys() {
    await this._moved;
    return this._store.getAllKeys();
  }
}
