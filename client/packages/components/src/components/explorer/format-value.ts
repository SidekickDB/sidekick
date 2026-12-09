// SidekickDB: one lodash module per function, with its file name: Node's ESM
// loader cannot take named exports from the CommonJS `lodash` entry.
import isObject from 'lodash/isObject.js';

export function formatVal(data: any, pretty?: boolean): string {
  if (isObject(data)) {
    return JSON.stringify(data, null, pretty ? 2 : undefined);
  }

  return String(data);
}
