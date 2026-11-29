// Docs: https://sidekickdb.co/docs/permissions

import { type SidekickRules } from '@sidekickdb/react';

const rules = {
  attrs: {
    allow: {
      create: 'false',
    },
  },
} satisfies SidekickRules;

export default rules;
