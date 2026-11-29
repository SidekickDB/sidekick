// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from '@sidekickdb/core';

const rules = {
  $default: {
    allow: {
      $default: 'false',
    },
  },
} satisfies SidekickRules;

export default rules;
