import { TxChunk } from './instatx.ts';
import { RoomSchemaShape } from './presence.ts';
import type {
  IContainEntitiesAndLinks,
  SidekickSchemaDef,
} from './schemaTypes.ts';

export interface IDatabase<
  Schema extends IContainEntitiesAndLinks<any, any> | {} = {},
  _RoomSchema extends RoomSchemaShape = {},
  WithCardinalityInference extends boolean = false,
> {
  tx: TxChunk<
    Schema extends IContainEntitiesAndLinks<any, any>
      ? Schema
      : SidekickSchemaDef<any, any, any>
  >;

  withCardinalityInference?: WithCardinalityInference;
}

export interface ISidekickDatabase<
  Schema extends SidekickSchemaDef<any, any, any>,
> {
  tx: TxChunk<Schema>;
}

export type DevtoolPosition =
  | 'bottom-left'
  | 'bottom-right'
  | 'top-right'
  | 'top-left';

export type DevtoolConfig = {
  /**
   * Position of the devtool panel on the screen
   * @default 'bottom-right'
   */
  position?: DevtoolPosition;

  /**
   * Hosts where the devtool should be shown
   * @default ['localhost']
   */
  allowedHosts?: string[];

  /**
   * Dashboard URI used to render the devtool. There is no default: the
   * devtool is only shown when this is set.
   */
  dashURI?: string;
};

export type StrictDevtoolConfig = {
  position: DevtoolPosition;
  allowedHosts: string[];
  dashURI?: string;
};
