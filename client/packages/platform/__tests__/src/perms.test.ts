import { test, expect } from 'vitest';

import {
  generatePermsTypescriptFile,
  permsTypescriptFileToCode,
} from '../../src/perms';

test('generates perms file', () => {
  expect(
    generatePermsTypescriptFile(
      {
        $files: {
          allow: {
            view: 'isOwner',
            create: 'isOwner',
          },
          bind: ['isOwner', "data.path.startsWith(auth.id + '/')"],
        },
      },
      '@sidekickdb/core',
    ),
  ).toEqual(`// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from "@sidekickdb/core";

const rules = {
  "$files": {
    "allow": {
      "view": "isOwner",
      "create": "isOwner"
    },
    "bind": [
      "isOwner",
      "data.path.startsWith(auth.id + '/')"
    ]
  }
} satisfies SidekickRules;

export default rules;
`);
});

test('generates empty perms file', () => {
  expect(generatePermsTypescriptFile(null, '@sidekickdb/core'))
    .toEqual(`// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from "@sidekickdb/core";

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
   *   bind: {"isOwner": "auth.id != null && auth.id == data.ownerId"},
   * },
   */
} satisfies SidekickRules;

export default rules;
`);
});

test('readsPermsFromFile', () => {
  const content = `// Docs: https://sidekickdb.co/docs/permissions

import type { SidekickRules } from "@sidekickdb/core";

const rules = {
  "$files": {
    "allow": {
      "view": "isOwner",
      "create": "isOwner"
    },
    "bind": [
      "isOwner",
      "data.path.startsWith(auth.id + '/')"
    ]
  }
} satisfies SidekickRules;

export default rules;
`;

  expect(permsTypescriptFileToCode(content, 'sidekick.perms.ts')).toEqual({
    $files: {
      allow: {
        view: 'isOwner',
        create: 'isOwner',
      },
      bind: ['isOwner', "data.path.startsWith(auth.id + '/')"],
    },
  });
});
