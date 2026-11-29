import {
  moveStore,
  StoreInterface,
  StoreInterfaceStoreName,
} from '@sidekickdb/core';

const version = 5;

// AsyncStorage is an optional peer dependency. The `require` must sit
// directly inside a `try` block: that's what makes Metro treat it as an
// optional dependency (`transformer.allowOptionalDependencies`, enabled by
// default in the Expo and React Native metro configs), so bundling doesn't
// fail when it isn't installed. When it can't be loaded, `init` surfaces a
// helpful error unless a custom `Store` is passed.
let AsyncStorage: any = null;
let asyncStorageLoadError: unknown = null;
try {
  AsyncStorage = require('@react-native-async-storage/async-storage').default;
} catch (e) {
  asyncStorageLoadError = e;
}

// The keys of one store under one name prefix.
class PrefixedKeys {
  constructor(private prefix: string) {}

  private makeKey(k: string): string {
    return this.prefix + k;
  }

  getRaw(k: string): Promise<string | null> {
    return AsyncStorage.getItem(this.makeKey(k));
  }

  async getItem(k: string) {
    const res = await this.getRaw(k);
    if (res === null) return res;
    return JSON.parse(res);
  }

  async setItem(k: string, v: any) {
    await AsyncStorage.setItem(this.makeKey(k), JSON.stringify(v));
  }

  async removeItem(k: string): Promise<void> {
    await AsyncStorage.removeItem(this.makeKey(k));
  }

  async getAllKeys(): Promise<string[]> {
    const allKeys = await AsyncStorage.getAllKeys();
    const keys: string[] = [];
    for (const key of allKeys) {
      if (key.startsWith(this.prefix)) {
        keys.push(key.substring(this.prefix.length));
      }
    }
    return keys;
  }

  async multiSet(keyValuePairs: Array<[string, any]>): Promise<void> {
    await AsyncStorage.multiSet(
      keyValuePairs.map(([k, v]) => [this.makeKey(k), JSON.stringify(v)]),
    );
  }

  // Deleted only after every key was read and copied, or was unparseable
  // JSON (moveStore). The pending transactions first, so that a removal that
  // stops halfway cannot leave them to be merged again.
  async removeAll(): Promise<void> {
    await AsyncStorage.removeItem(this.makeKey('pendingMutations'));
    const keys = await this.getAllKeys();
    if (keys.length) {
      await AsyncStorage.multiRemove(keys.map((k) => this.makeKey(k)));
    }
  }
}

export class AsyncStorageStore extends StoreInterface {
  private keys: PrefixedKeys;
  private moved: Promise<void>;
  constructor(appId: string, dbName: StoreInterfaceStoreName) {
    super(appId, dbName);
    this.keys = new PrefixedKeys(`sidekick_${appId}_${version}_${dbName}_`);
    // SidekickDB: one-time migration of the keys stored under the old name
    // (moveStore in @sidekickdb/core says how they merge).
    const old = new PrefixedKeys(`instant_${appId}_${version}_${dbName}_`);
    this.moved = moveStore(dbName, old, this.keys, () => old.removeAll());
  }

  async getItem(k: string) {
    await this.moved;
    return this.keys.getItem(k);
  }

  async setItem(k: string, v: any) {
    await this.moved;
    await this.keys.setItem(k, v);
  }

  async removeItem(k: string): Promise<void> {
    await this.moved;
    await this.keys.removeItem(k);
  }

  async getAllKeys(): Promise<string[]> {
    await this.moved;
    return this.keys.getAllKeys();
  }

  async multiSet(keyValuePairs: Array<[string, any]>): Promise<void> {
    await this.moved;
    await this.keys.multiSet(keyValuePairs);
  }
}

class MissingStore extends StoreInterface {
  constructor(appId: string, dbName: StoreInterfaceStoreName) {
    super(appId, dbName);
    throw new Error(
      'SidekickDB needs a store to persist data on device. ' +
        'Install `@react-native-async-storage/async-storage`, ' +
        'or pass a `Store` to `init` (e.g. from `@sidekickdb/react-native-mmkv` or `@sidekickdb/expo-sqlite`).' +
        (asyncStorageLoadError
          ? `\n\nLoading async-storage failed with: ${asyncStorageLoadError}`
          : ''),
    );
  }

  async getItem(_k: string): Promise<any> {
    return null;
  }

  async removeItem(_k: string): Promise<void> {}

  async multiSet(_keyValuePairs: Array<[string, any]>): Promise<void> {}

  async getAllKeys(): Promise<string[]> {
    return [];
  }
}

export default AsyncStorage ? AsyncStorageStore : MissingStore;
