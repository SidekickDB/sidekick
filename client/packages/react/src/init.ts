import type {
  SidekickConfig,
  SidekickSchemaDef,
  SidekickUnknownSchema,
} from '@sidekickdb/core';

import SidekickReactWebDatabase from './SidekickReactWebDatabase.ts';
import version from './version.ts';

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
): SidekickReactWebDatabase<
  Schema,
  UseDates,
  SidekickConfig<Schema, UseDates>
> {
  const configStrict = {
    ...config,
    useDateObjects: (config.useDateObjects ?? false) as UseDates,
  };
  return new SidekickReactWebDatabase<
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
 * import { init_experimental } from "@sidekickdb/react"
 * const db = init_experimental({  ...  });
 *
 * // After
 * import { init } from "@sidekickdb/react"
 * const db = init({ ...  });
 */
export const init_experimental = init;
