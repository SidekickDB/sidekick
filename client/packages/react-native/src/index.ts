import 'react-native-get-random-values';

import Store from './Storage';
import EventSourceImpl from './EventSourceImpl';
import NetworkListener from './NetworkListener';
import version from './version';
import { streamConstructors } from './Streams';

import { SidekickReactAbstractDatabase } from '@sidekickdb/react-common';

import {
  i,
  id,
  tx,
  lookup,
  // error
  SidekickAPIError,
  setSidekickWarningsEnabled,

  // sync table enums
  SyncTableCallbackEventType,

  // types
  createSidekickRouteHandler,
  type RoomSchemaShape,
  type SidekickQuery,
  type SidekickQueryResult,
  type SidekickSchema,
  type SidekickSchemaDatabase,
  type ConnectionStatus,
  type BackwardsCompatibleSchema,
  type ISidekickDatabase,
  type Config,
  type Query,
  type QueryResponse,
  type SidekickObject,
  type AuthState,
  type User,

  // presence types
  type PresencePeer,

  // schema types
  type AttrsDefs,
  type CardinalityKind,
  type DataAttrDef,
  type EntitiesDef,
  type EntitiesWithLinks,
  type EntityDef,
  type SidekickGraph,
  type SidekickUnknownSchemaDef,
  type LinkAttrDef,
  type LinkDef,
  type LinksDef,
  type ResolveAttrs,
  type ValueTypes,
  type SidekickEntity,
  type ConfigWithSchema,
  type InstaQLEntity,
  type InstaQLResult,
  type InstaQLEntitySubquery,
  type RoomsOf,
  type RoomsDef,
  type PresenceOf,
  type TopicsOf,
  type TopicOf,
  type RoomHandle,
  type CreateParams,
  type SidekickConfig,
  type SidekickSchemaDef,
  type SidekickUnknownSchema,
  type TransactionChunk,
  type SidekickRules,
  type UpdateParams,
  type LinkParams,
  type ValidQuery,
  type CheckMagicCodeParams,
  type CheckMagicCodeResponse,
  type ExchangeCodeForTokenParams,
  type SendMagicCodeParams,
  type SendMagicCodeResponse,
  type SignInWithIdTokenParams,
  type VerifyMagicCodeParams,
  type VerifyResponse,

  // storage types
  type FileOpts,
  type UploadFileResponse,
  type DeleteFileResponse,

  // sync table types
  type SyncTableCallback,
  type SyncTableCallbackEvent,
  type SyncTableInitialSyncBatch,
  type SyncTableInitialSyncComplete,
  type SyncTableSyncTransaction,
  type SyncTableLoadFromStorage,
  type SyncTableSetupError,
  StoreInterface,
  type StoreInterfaceStoreName,
  CreateReadStreamOpts,
  CreateWriteStreamOpts,
  SidekickWritableStream,
  SidekickReadableStream,
  type Logger,
} from '@sidekickdb/core';

/**
 *
 * The first step: init your application!
 *
 * Find your `appId` in your SidekickDB dashboard.
 *
 * @example
 *  import { init } from "@sidekickdb/react-native"
 *
 *  const db = init({ appId: "my-app-id", apiURI: "https://sidekick.example.com" })
 *
 *  // You can also provide a schema for type safety and editor autocomplete!
 *
 *  import { init } from "@sidekickdb/react-native"
 *  import schema from ""../sidekick.schema.ts";
 *
 *  const db = init({ appId: "my-app-id", apiURI: "https://sidekick.example.com", schema })
 *
 *  // To learn more: https://sidekickdb.co/docs/modeling-data
 */
function init<
  Schema extends SidekickSchemaDef<any, any, any> = SidekickUnknownSchema,
  UseDates extends boolean = false,
>(
  // Allows config with missing `useDateObjects`, but keeps `UseDates`
  // as a non-nullable in the SidekickConfig type.
  config: Omit<SidekickConfig<Schema, UseDates>, 'useDateObjects'> & {
    useDateObjects?: UseDates;
  },
): SidekickReactNativeDatabase<
  Schema,
  UseDates,
  SidekickConfig<Schema, UseDates>
> {
  const configStrict = {
    ReadableStream: streamConstructors.ReadableStream,
    WritableStream: streamConstructors.WritableStream,
    ...config,
    useDateObjects: (config.useDateObjects ?? false) as UseDates,
  };
  return new SidekickReactNativeDatabase<
    Schema,
    UseDates,
    SidekickConfig<Schema, UseDates>
  >(configStrict, {
    '@sidekickdb/react': version,
  });
}

/**
 * @deprecated
 * `init_experimental` is deprecated. You can replace it with `init`.
 *
 * @example
 *
 * // Before
 * import { init_experimental } from "@sidekickdb/react-native"
 * const db = init_experimental({  ...  });
 *
 * // After
 * import { init } from "@sidekickdb/react-native"
 * const db = init({ ...  });
 */
const init_experimental = init;

class SidekickReactNativeDatabase<
  Schema extends SidekickSchemaDef<any, any, any>,
  UseDates extends boolean,
  Config extends SidekickConfig<Schema, UseDates> = SidekickConfig<
    Schema,
    UseDates
  >,
> extends SidekickReactAbstractDatabase<Schema, UseDates, Config> {
  static Store = Store;
  static NetworkListener = NetworkListener;
  static EventSourceImpl = EventSourceImpl;
}

export {
  init,
  init_experimental,
  id,
  tx,
  lookup,
  i,
  createSidekickRouteHandler,
  SidekickReactNativeDatabase,

  // error
  SidekickAPIError,
  setSidekickWarningsEnabled,

  // sync table enums
  SyncTableCallbackEventType,

  // types
  type Config,
  type Query,
  type QueryResponse,
  type SidekickObject,
  type User,
  type AuthState,
  type ConnectionStatus,
  type SidekickQuery,
  type SidekickQueryResult,
  type SidekickSchema,
  type SidekickSchemaDatabase,
  type ISidekickDatabase,
  type SidekickEntity,
  type RoomSchemaShape,

  // presence types
  type PresencePeer,

  // schema types
  type AttrsDefs,
  type CardinalityKind,
  type DataAttrDef,
  type EntitiesDef,
  type EntitiesWithLinks,
  type EntityDef,
  type SidekickGraph,
  type CreateParams,
  type LinkAttrDef,
  type SidekickConfig,
  type LinkDef,
  type SidekickUnknownSchemaDef,
  type LinksDef,
  type RoomsOf,
  type RoomsDef,
  type RoomHandle,
  type PresenceOf,
  type TopicsOf,
  type TopicOf,
  type ResolveAttrs,
  type ValueTypes,
  type InstaQLEntity,
  type InstaQLResult,
  type InstaQLEntitySubquery,
  type SidekickSchemaDef,
  type SidekickUnknownSchema,
  type BackwardsCompatibleSchema,
  type SidekickRules,
  type UpdateParams,
  type LinkParams,
  type ValidQuery,
  type CheckMagicCodeParams,
  type CheckMagicCodeResponse,
  type ExchangeCodeForTokenParams,
  type SendMagicCodeParams,
  type TransactionChunk,
  type SendMagicCodeResponse,
  type SignInWithIdTokenParams,
  type VerifyMagicCodeParams,
  type VerifyResponse,

  // storage types
  type FileOpts,
  type UploadFileResponse,
  type DeleteFileResponse,

  // stream types
  type CreateReadStreamOpts,
  type CreateWriteStreamOpts,
  type SidekickWritableStream,
  type SidekickReadableStream,

  // custom store
  StoreInterface,
  type StoreInterfaceStoreName,

  // sync table types
  type SyncTableCallback,
  type SyncTableCallbackEvent,
  type SyncTableInitialSyncBatch,
  type SyncTableInitialSyncComplete,
  type SyncTableSyncTransaction,
  type SyncTableLoadFromStorage,
  type SyncTableSetupError,

  // logger
  type Logger,
};
