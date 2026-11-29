import fs from 'fs-extra';
import {
  permsTypescriptFileToCode,
  schemaTypescriptFileToSidekickSchema,
} from '@sidekickdb/platform';

export function getRules(
  projectDir: string,
): { code: Record<string, any> } | null {
  for (const path of ['src/sidekick.perms.ts', 'sidekick.perms.ts']) {
    try {
      const content = fs.readFileSync(`${projectDir}/${path}`, 'utf8');
      return { code: permsTypescriptFileToCode(content, path) };
    } catch (_e) {}
  }
  return null;
}

export function getSchema(
  projectDir: string,
): ReturnType<typeof schemaTypescriptFileToSidekickSchema> | null {
  for (const path of ['src/sidekick.schema.ts', 'sidekick.schema.ts']) {
    try {
      const content = fs.readFileSync(`${projectDir}/${path}`, 'utf8');
      return schemaTypescriptFileToSidekickSchema(content, path);
    } catch (_e) {}
  }
  return null;
}
