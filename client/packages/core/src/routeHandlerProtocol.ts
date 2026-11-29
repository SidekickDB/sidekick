import type { User } from './clientTypes.ts';

/**
 * Known payloads sent to `firstPartyPath` and handled by
 * `createSidekickRouteHandler`.
 */
export type SidekickRouteHandlerPayloadByType = {
  'sync-user': {
    appId: string;
    user: User | null;
  };
};

/** Known `type` values for SidekickDB route handler request bodies. */
export type SidekickRouteHandlerType = keyof SidekickRouteHandlerPayloadByType;

/** A valid request body for SidekickDB's first-party route handler protocol. */
export type SidekickRouteHandlerBody<
  Type extends SidekickRouteHandlerType = SidekickRouteHandlerType,
> = {
  [KnownType in Type]: {
    type: KnownType;
  } & SidekickRouteHandlerPayloadByType[KnownType];
}[Type];
