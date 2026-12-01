import {
  // types
  type AuthState,
  type User,
  type ConnectionStatus,
  type TransactionChunk,
  type RoomSchemaShape,
  type SideQLOptions,
  type SidekickConfig,
  type PageInfoResponse,
  type SideQLLifecycleState,
  type SideQLResponse,
  type InfiniteQuerySubscription,
  type ValidQuery,
  // classes
  Auth,
  Storage,
  Streams,
  txInit,
  SidekickCoreDatabase,
  init as core_init,
  coerceQuery,
  getInfiniteQueryInitialSnapshot,
  SidekickSchemaDef,
  RoomsOf,
  SidekickError,
  ISidekickDatabase,
} from '@sidekickdb/core';

import { createSignal, createEffect, onCleanup, createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { SidekickSolidRoom, rooms } from './SidekickSolidRoom.js';
import version from './version.js';

const defaultState = {
  isLoading: true,
  data: undefined,
  pageInfo: undefined,
  error: undefined,
} as const;

export type InfiniteQueryState<
  Schema extends SidekickSchemaDef<any, any, any>,
  Q extends ValidQuery<Q, Schema>,
  UseDates extends boolean,
> = {
  isLoading: boolean;
  error: { message: string } | undefined;
  data: SideQLResponse<Schema, Q, UseDates> | undefined;
  canLoadNextPage: boolean;
  loadNextPage: () => void;
};

const defaultAuthState: AuthState = {
  isLoading: true,
  user: undefined,
  error: undefined,
};

function stateForResult(result: any) {
  return {
    isLoading: !Boolean(result),
    data: undefined,
    pageInfo: undefined,
    error: undefined,
    ...(result ? result : {}),
  };
}

export class SidekickSolidDatabase<
  Schema extends SidekickSchemaDef<any, any, any>,
  UseDates extends boolean = false,
  Rooms extends RoomSchemaShape = RoomsOf<Schema>,
> implements ISidekickDatabase<Schema>
{
  public tx = txInit<Schema>();

  public auth: Auth;
  public storage: Storage;
  public streams: Streams;
  public core: SidekickCoreDatabase<Schema, UseDates>;

  constructor(core: SidekickCoreDatabase<Schema, UseDates>) {
    this.core = core;
    this.auth = this.core.auth;
    this.storage = this.core.storage;
    this.streams = this.core.streams;
  }

  /**
   * Returns a unique ID for a given `name`. It's stored in local storage,
   * so you will get the same ID across sessions.
   *
   * @example
   *  const deviceId = await db.getLocalId('device');
   */
  getLocalId = (name: string): Promise<string> => {
    return this.core.getLocalId(name);
  };

  /**
   * Use this to write data! You can create, update, delete, and link objects
   *
   * @see https://sidekickdb.co/docs/sideml
   *
   * @example
   *   const goalId = id();
   *   db.transact(db.tx.goals[goalId].update({title: "Get fit"}))
   */
  transact = (
    chunks: TransactionChunk<any, any> | TransactionChunk<any, any>[],
  ) => {
    return this.core.transact(chunks);
  };

  /**
   * One time query for the logged in state.
   *
   * @see https://sidekickdb.co/docs/auth
   * @example
   *   const user = await db.getAuth();
   *   console.log('logged in as', user.email)
   */
  getAuth(): Promise<User | null> {
    return this.core.getAuth();
  }

  /**
   * Use this for one-off queries.
   * Returns local data if available, otherwise fetches from the server.
   *
   * @see https://sidekickdb.co/docs/sideql
   *
   * @example
   *  const resp = await db.queryOnce({ goals: {} });
   *  console.log(resp.data.goals)
   */
  queryOnce = <Q extends ValidQuery<Q, Schema>>(
    query: Q,
    opts?: SideQLOptions,
  ): Promise<{
    data: SideQLResponse<Schema, Q, UseDates>;
    pageInfo: PageInfoResponse<Q>;
  }> => {
    return this.core.queryOnce(query, opts);
  };

  // -----------
  // Solid reactive hooks

  /**
   * Use this to query your data!
   *
   * @see https://sidekickdb.co/docs/sideql
   *
   * @example
   *   const state = db.useQuery({ goals: {} });
   *   // state().isLoading, state().error, state().data
   */
  useQuery = <Q extends ValidQuery<Q, Schema>>(
    query: (() => null | Q) | null | Q,
    opts?: SideQLOptions,
  ): Accessor<SideQLLifecycleState<Schema, Q, UseDates>> => {
    const [state, setState] = createSignal<
      SideQLLifecycleState<Schema, Q, UseDates>
    >(defaultState as SideQLLifecycleState<Schema, Q, UseDates>);

    createEffect(() => {
      const resolvedQuery = typeof query === 'function' ? query() : query;

      if (!resolvedQuery) {
        setState(
          () => defaultState as SideQLLifecycleState<Schema, Q, UseDates>,
        );
        return;
      }

      let q = resolvedQuery;
      if (opts && 'ruleParams' in opts) {
        q = { $$ruleParams: (opts as any)['ruleParams'], ...q };
      }

      const coerced = coerceQuery(q);
      const prev = this.core._reactor.getPreviousResult(coerced);
      if (prev) {
        setState(
          () =>
            stateForResult(prev) as SideQLLifecycleState<Schema, Q, UseDates>,
        );
      }

      const unsub = this.core.subscribeQuery<Q, UseDates>(coerced, (result) => {
        setState(
          () =>
            Object.assign(
              {
                isLoading: false,
                data: undefined,
                pageInfo: undefined,
                error: undefined,
              },
              result,
            ) as SideQLLifecycleState<Schema, Q, UseDates>,
        );
      });

      onCleanup(unsub);
    });

    return state;
  };

  /**
   * Subscribe to a query and incrementally load more items.
   *
   * Only one top level namespace in the query is allowed.
   *
   * @see https://sidekickdb.co/docs/sideql
   *
   * @example
   *   const state = db.useInfiniteQuery({
   *     posts: {
   *       $: {
   *         limit: 20,
   *         order: { createdAt: 'desc' },
   *       },
   *     },
   *   });
   *   // state().data, state().isLoading, state().error,
   *   // state().canLoadNextPage, state().loadNextPage()
   */
  useInfiniteQuery = <Q extends ValidQuery<Q, Schema>>(
    query: (() => null | Q) | null | Q,
    opts?: SideQLOptions,
  ): Accessor<InfiniteQueryState<Schema, Q, UseDates>> => {
    let sub: InfiniteQuerySubscription | null = null;
    const loadNextPage = () => sub?.loadNextPage();

    const [state, setState] = createSignal<
      InfiniteQueryState<Schema, Q, UseDates>
    >({
      isLoading: true,
      error: undefined,
      data: undefined,
      canLoadNextPage: false,
      loadNextPage,
    });

    createEffect(() => {
      const resolvedQuery = typeof query === 'function' ? query() : query;

      if (!resolvedQuery) {
        sub = null;
        setState(() => ({
          isLoading: true,
          error: undefined,
          data: undefined,
          canLoadNextPage: false,
          loadNextPage,
        }));
        return;
      }

      const snapshot = getInfiniteQueryInitialSnapshot<Schema, Q, UseDates>(
        this.core,
        resolvedQuery,
        opts,
      );
      setState(() => ({
        ...snapshot,
        isLoading: !snapshot.data && !snapshot.error,
        loadNextPage,
      }));

      sub = this.core.subscribeInfiniteQuery<Q>(
        resolvedQuery,
        (resp) => {
          setState(() => ({
            ...resp,
            isLoading: false,
            loadNextPage,
          }));
        },
        opts,
      );

      onCleanup(() => {
        sub?.unsubscribe();
        sub = null;
      });
    });

    return state;
  };

  /**
   * Listen for the logged in state. This is useful
   * for deciding when to show a login screen.
   *
   * @see https://sidekickdb.co/docs/auth
   * @example
   *  function App() {
   *    const auth = db.useAuth();
   *    // auth().isLoading, auth().user, auth().error
   *  }
   */
  useAuth = (): Accessor<AuthState> => {
    const [state, setState] = createSignal<AuthState>(
      this.core._reactor._currentUserCached ?? defaultAuthState,
    );

    createEffect(() => {
      const unsub = this.core.subscribeAuth((auth) => {
        setState({ isLoading: false, ...auth });
      });

      onCleanup(unsub);
    });

    return state;
  };

  /**
   * Subscribe to the currently logged in user.
   * If the user is not logged in, this will throw an Error.
   *
   * @see https://sidekickdb.co/docs/auth
   * @example
   *  function UserDisplay() {
   *    const user = db.useUser();
   *    return <div>Logged in as: {user().email}</div>
   *  }
   */
  useUser = (): Accessor<User> => {
    const auth = this.useAuth();
    return createMemo(() => {
      const { user } = auth();
      if (!user) {
        throw new SidekickError(
          'useUser must be used within an auth-protected route',
        );
      }
      return user;
    });
  };

  /**
   * Listen for connection status changes to SidekickDB.
   *
   * @see https://sidekickdb.co/docs/patterns#listen-to-sidekick-db-connection-status
   * @example
   *  function App() {
   *    const status = db.useConnectionStatus();
   *    return <div>Connection state: {status()}</div>
   *  }
   */
  useConnectionStatus = (): Accessor<ConnectionStatus> => {
    const [status, setStatus] = createSignal<ConnectionStatus>(
      this.core._reactor.status as ConnectionStatus,
    );

    createEffect(() => {
      const unsub = this.core.subscribeConnectionStatus((newStatus) => {
        setStatus(() => newStatus);
      });

      onCleanup(unsub);
    });

    return status;
  };

  /**
   * A hook that returns a unique ID for a given `name`. localIds are
   * stored in local storage, so you will get the same ID across sessions.
   *
   * Initially returns `null`, and then loads the localId.
   *
   * @example
   * const deviceId = db.useLocalId('device');
   * // deviceId() is null initially, then the ID string
   */
  useLocalId = (name: string): Accessor<string | null> => {
    const [localId, setLocalId] = createSignal<string | null>(null);

    createEffect(() => {
      let mounted = true;
      this.getLocalId(name).then((id) => {
        if (mounted) {
          setLocalId(() => id);
        }
      });
      onCleanup(() => {
        mounted = false;
      });
    });

    return localId;
  };

  /**
   * Obtain a handle to a room, which allows you to listen to topics and presence data
   *
   * @see https://sidekickdb.co/docs/presence-and-topics
   *
   * @example
   *  const room = db.room('chat', roomId);
   *  const presence = db.rooms.usePresence(room);
   */
  room<RoomType extends keyof Rooms>(
    type: RoomType = '_defaultRoomType' as RoomType,
    id: string = '_defaultRoomId',
  ) {
    return new SidekickSolidRoom<Schema, Rooms, RoomType>(this.core, type, id);
  }

  /**
   * Hooks for working with rooms
   *
   * @see https://sidekickdb.co/docs/presence-and-topics
   *
   * @example
   *  const room = db.room('chat', roomId);
   *  const presence = db.rooms.usePresence(room);
   *  const publish = db.rooms.usePublishTopic(room, 'emoji');
   */
  rooms = rooms;
}

// -----------
// init

/**
 * The first step: init your application!
 *
 * Find your `appId` in your SidekickDB dashboard.
 *
 * @example
 *  import { init } from "@sidekickdb/solidjs"
 *
 *  const db = init({ appId: "my-app-id", apiURI: "https://sidekick.example.com" })
 *
 *  // You can also provide a schema for type safety and editor autocomplete!
 *
 *  import { init } from "@sidekickdb/solidjs"
 *  import schema from "../sidekick.schema.ts";
 *
 *  const db = init({ appId: "my-app-id", apiURI: "https://sidekick.example.com", schema })
 */
export function init<
  Schema extends SidekickSchemaDef<any, any, any>,
  UseDates extends boolean = false,
>(
  config: Omit<SidekickConfig<Schema, UseDates>, 'useDateObjects'> & {
    useDateObjects?: UseDates;
  },
): SidekickSolidDatabase<Schema, UseDates> {
  const coreDb = core_init<Schema, UseDates>(config, undefined, undefined, {
    '@sidekickdb/solidjs': version,
  });
  return new SidekickSolidDatabase<Schema, UseDates>(coreDb);
}
