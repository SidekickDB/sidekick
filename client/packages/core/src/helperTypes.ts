import type {
  SideQLEntity,
  SideQLResult,
  SideQLParams,
  Remove$,
} from './queryTypes.ts';
import type {
  IContainEntitiesAndLinks,
  SidekickSchemaDef,
} from './schemaTypes.ts';
import type { ISidekickDatabase } from './coreTypes.ts';

/**
 * @deprecated
 * `SidekickQuery` is deprecated. Use `SideQLParams` instead.
 *
 * @example
 *  // Before
 *  const db = init_experimental({ ...config, schema });
 *  type DB = typeof db;
 *  const myQuery = { ... } satisfies SidekickQuery<DB>;
 *
 *  // After
 *  type Schema = typeof schema;
 *  const myQuery = { ... } satisfies SideQLParams<Schema>;
 */
export type SidekickQuery<DB extends ISidekickDatabase<any>> =
  DB extends ISidekickDatabase<infer Schema> ? SideQLParams<Schema> : never;

/**
 * @deprecated
 * `SidekickQueryResult` is deprecated. Use `SideQLResult` instead.
 *
 * @example
 * // Before
 * const db = init_experimental({ ...config, schema });
 * type DB = typeof db;
 * type MyQueryResult = SidekickQueryResult<DB, typeof myQuery>;
 *
 * // After
 * type Schema = typeof schema;
 * type MyQueryResult = SideQLResult<Schema, typeof myQuery>;
 */
export type SidekickQueryResult<DB extends ISidekickDatabase<any>, Q> =
  DB extends ISidekickDatabase<infer Schema>
    ? Q extends SideQLParams<Schema> | undefined
      ? SideQLResult<Schema, Remove$<Q>>
      : never
    : never;
/**
 * @deprecated
 * `SidekickSchema` is deprecated. Use typeof schema directly:
 * @example
 * // Before
 * const db = init_experimental({ ...config, schema });
 * type Schema = SidekickSchema<typeof db>;
 *
 * // After
 * type Schema = typeof schema;
 */
export type SidekickSchema<DB extends ISidekickDatabase<any>> =
  DB extends ISidekickDatabase<infer Schema> ? Schema : never;

/**
 * @deprecated
 * `SidekickEntity` is deprecated. Use `SideQLEntity` instead.
 *
 * @example
 * // Before
 * const db = init_experimental({ ...config, schema });
 * type DB = typeof db;
 * type MyEntity = SidekickEntity<DB, "myEntityName">;
 *
 * // After
 * type Schema = typeof schema;
 * type MyEntity = SideQLEntity<Schema, "myEntityName">;
 */
export type SidekickEntity<
  DB extends ISidekickDatabase<any>,
  EntityName extends DB extends ISidekickDatabase<infer Schema>
    ? Schema extends IContainEntitiesAndLinks<infer Entities, any>
      ? keyof Entities
      : never
    : never,
  Query extends
    | (DB extends ISidekickDatabase<infer Schema>
        ? Schema extends IContainEntitiesAndLinks<infer Entities, any>
          ? {
              [QueryPropName in keyof Entities[EntityName]['links']]?: any;
            }
          : never
        : never)
    | {} = {},
> =
  DB extends ISidekickDatabase<infer Schema>
    ? SideQLEntity<Schema, EntityName, Query>
    : never;

/**
 * @deprecated
 * `SidekickSchemaDatabase` is deprecated. You generally don't need to
 * create a return type for a DB. But, if you like you can use `ISidekickDatabase`:
 *
 * @example
 * // Before
 * type DB = SidekickSchemaDatabase<typeof schema>;
 *
 * // After
 * type DB = ISidekickDatabase<typeof schema>;
 */
export type SidekickSchemaDatabase<
  Schema extends SidekickSchemaDef<any, any, any>,
  _T1 extends any = any,
  _T2 extends any = any,
> = ISidekickDatabase<Schema>;
