// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from '@sidekickdb/react-native';

const rules = {
  /**
   * Welcome to SidekickDB's permission system!
   * Right now your rules are empty. To start filling them in, check out the docs:
   * https://sidekickdb.co/docs/permissions
   *
   * Here's an example to give you a feel:
   * posts: {
   *   allow: {
   *     view: "true",
   *     create: "isOwner",
   *     update: "isOwner",
   *     delete: "isOwner",
   *   },
   *   bind: ["isOwner", "auth.id != null && auth.id == data.creatorId"],
   * },
   */
  $default: {
    allow: {
      $default: 'true',
    },
  },
} satisfies SidekickRules;

export default rules;
