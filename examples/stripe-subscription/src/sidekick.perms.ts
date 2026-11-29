// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from "@sidekickdb/react";

const rules = {
  posts: {
    allow: {
      view: "true",
      create: "false",
      delete: "false",
      update: "false",
    },
    bind: ["isSubscriber", "auth.subscriptionStatus == 'active'"],
    fields: {
      content: "!data.isPremium || isSubscriber",
    },
  },
} satisfies SidekickRules;

export default rules;
