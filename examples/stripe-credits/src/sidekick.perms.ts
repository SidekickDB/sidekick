// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from "@sidekickdb/react";

const rules = {
  haikus: {
    allow: {
      view: "isAuthor",
      create: "false", // Created via admin SDK
      update: "false",
      delete: "isAuthor",
    },
    bind: ["isAuthor", "auth.id in data.ref('author.id')"],
  },
} satisfies SidekickRules;

export default rules;
