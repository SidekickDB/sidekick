import {
  id,
  tx,
  lookup,
  i,

  // error
  SidekickAPIError,

  // sync table enums
  SyncTableCallbackEventType,

  // types
  type QueryResponse,
  type SidekickQuery,
  type SidekickQueryResult,
  type SidekickSchema,
  type SidekickObject,
  type SidekickEntity,
  type SidekickSchemaDatabase,
  type SidekickUnknownSchemaDef,
  type ISidekickDatabase,
  type User,
  type AuthState,
  type Query,
  type Config,
  type InstaQLParams,
  type ConnectionStatus,
  type ValidQuery,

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
  type SidekickConfig,
  type LinkAttrDef,
  type LinkDef,
  type LinksDef,
  type ResolveAttrs,
  type ValueTypes,
  type InstaQLEntity,
  type InstaQLFields,
  type InstaQLResult,
  type InstaQLEntitySubquery,
  type RoomsOf,
  type RoomsDef,
  type PresenceOf,
  type TopicsOf,
  type TopicOf,
  type RoomHandle,
  type TransactionChunk,
  type SidekickUnknownSchema,
  type SidekickSchemaDef,
  type BackwardsCompatibleSchema,
  type SidekickRules,
  type UpdateParams,
  type LinkParams,
  type CreateParams,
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
  createSidekickRouteHandler,
  type SidekickRouteHandlerPayloadByType,
  type SidekickRouteHandlerType,
  type SidekickRouteHandlerBody,
  type StoreInterfaceStoreName,
  type Logger,
} from '@sidekickdb/core';

import { SidekickSvelteDatabase } from './SidekickSvelteDatabase.svelte.js';
import { init } from './SidekickSvelteDatabase.svelte.js';
import { SidekickSvelteRoom } from './SidekickSvelteRoom.svelte.js';
import SignedIn from './SignedIn.svelte';
import SignedOut from './SignedOut.svelte';
import Cursors from './Cursors.svelte';

export {
  id,
  tx,
  lookup,
  init,
  SidekickSvelteDatabase,
  SidekickSvelteRoom,
  SignedIn,
  SignedOut,
  Cursors,
  i,

  // error
  SidekickAPIError,

  // sync table enums
  SyncTableCallbackEventType,

  // types
  type Config,
  type SidekickConfig,
  type SidekickUnknownSchemaDef,
  type Query,
  type QueryResponse,
  type SidekickObject,
  type User,
  type AuthState,
  type ConnectionStatus,
  type SidekickQuery,
  type SidekickQueryResult,
  type SidekickSchema,
  type SidekickEntity,
  type SidekickSchemaDatabase,
  type ISidekickDatabase,
  type InstaQLParams,
  type ValidQuery,
  type InstaQLFields,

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
  type LinkAttrDef,
  type LinkDef,
  type LinksDef,
  type ResolveAttrs,
  type ValueTypes,
  type InstaQLEntity,
  type InstaQLResult,
  type InstaQLEntitySubquery,
  type RoomsOf,
  type RoomsDef,
  type TransactionChunk,
  type PresenceOf,
  type TopicsOf,
  type TopicOf,
  type RoomHandle,
  type SidekickUnknownSchema,
  type SidekickSchemaDef,
  type BackwardsCompatibleSchema,
  type SidekickRules,
  type UpdateParams,
  type LinkParams,
  type CreateParams,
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

  // Server helper
  createSidekickRouteHandler,
  type SidekickRouteHandlerPayloadByType,
  type SidekickRouteHandlerType,
  type SidekickRouteHandlerBody,

  // logger
  type Logger,
};
