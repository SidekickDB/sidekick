import {
  SidekickConfig,
  SidekickSchemaDef,
  SidekickUnknownSchema,
} from '@sidekickdb/core';

import version from '../version.ts';

import { SidekickNextDatabase } from './SidekickNextDatabase.tsx';

export {
  getUnverifiedUserFromSidekickCookie,
  getUserFromSidekickCookie,
} from './getUserFromSidekickCookie.ts';

export { SidekickNextDatabase } from './SidekickNextDatabase.tsx';
export { SidekickSuspenseProvider } from './SidekickSuspenseProvider.tsx';

export { createSidekickRouteHandler } from '@sidekickdb/core';

/**
 *
 * The first step: init your application!
 *
 * Find your `appId` in your SidekickDB dashboard.
 *
 * @example
 *  import { init } from "@sidekickdb/react"
 *
 *  const db = init({ appId: "my-app-id", apiURI: "https://sidekick.example.com" })
 *
 *  // You can also provide a schema for type safety and editor autocomplete!
 *
 *  import { init } from "@sidekickdb/react"
 *  import schema from ""../sidekick.schema.ts";
 *
 *  const db = init({ appId: "my-app-id", apiURI: "https://sidekick.example.com", schema })
 *
 *  // To learn more: https://sidekickdb.co/docs/modeling-data
 */
export function init<
  Schema extends SidekickSchemaDef<any, any, any> = SidekickUnknownSchema,
  UseDates extends boolean = false,
>(
  // Allows config with missing `useDateObjects`, but keeps `UseDates`
  // as a non-nullable in the SidekickConfig type.
  config: Omit<SidekickConfig<Schema, UseDates>, 'useDateObjects'> & {
    useDateObjects?: UseDates;
  },
): SidekickNextDatabase<Schema, UseDates> {
  return new SidekickNextDatabase<Schema, UseDates>(config, {
    '@sidekickdb/react': version,
  });
}
