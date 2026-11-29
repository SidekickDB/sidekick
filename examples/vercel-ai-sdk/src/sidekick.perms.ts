// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from '@sidekickdb/react';

const rules = {
  chats: {
    bind: {
      isOwner: 'auth.id != null && auth.id == data.owner',
    },
    allow: {
      view: 'true',
      create: 'isOwner',
      delete: 'false',
      update: 'false',
    },
  },
  $streams: {
    allow: {
      view: 'true',
      create: 'false',
      delete: 'false',
      update: 'false',
    },
  },
  messages: {
    allow: {
      view: 'true',
      create: 'false',
      delete: 'false',
      update: 'false',
    },
  },
  previewApps: {
    allow: {
      view: 'true',
      create: 'false',
      delete: 'false',
      update: 'false',
    },
  },
} satisfies SidekickRules;

export default rules;
