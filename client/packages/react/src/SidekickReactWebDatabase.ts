import type { SidekickConfig, SidekickSchemaDef } from '@sidekickdb/core';
import { SidekickReactAbstractDatabase } from '@sidekickdb/react-common';
import { EventSource } from 'eventsource';

export default class SidekickReactWebDatabase<
  Schema extends SidekickSchemaDef<any, any, any>,
  UseDates extends boolean = false,
  Config extends SidekickConfig<Schema, UseDates> = SidekickConfig<
    Schema,
    UseDates
  >,
> extends SidekickReactAbstractDatabase<Schema, UseDates, Config> {
  static EventSourceImpl = EventSource;
}
