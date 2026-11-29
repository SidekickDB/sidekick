import {
  AttrsDefs,
  CardinalityKind,
  DataAttrDef,
  EntityDef,
  SidekickDBAttr,
  SidekickDBCheckedDataType,
  SidekickDBIdent,
  SidekickSchemaDef,
  LinkAttrDef,
  RoomsDef,
} from '@sidekickdb/core';

import {
  indentLines,
  joinWithTrailingSep,
  sortedEntries,
  formatKey,
  GenericSchemaDef,
} from './util.ts';

export type SidekickAPIPlatformSchema = {
  refs: Record<string, SidekickDBAttr>;
  blobs: Record<string, Record<string, SidekickDBAttr>>;
};

export type SidekickAPISchemaPlanAddAttrStep = {
  type: 'add-attr';
  friendlyDescription: string;
  attr: SidekickDBAttr;
};

export type SidekickAPISchemaPlanDeleteAttrStep = {
  type: 'delete-attr';
  friendlyDescription: string;
  attrId: string;
};

export type SidekickAPISchemaPlanUpdateAttrStep = {
  type: 'update-attr';
  friendlyDescription: string;
  attr: SidekickDBAttr;
};

export type SidekickAPISchemaPlanIndexStep = {
  type: 'index';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

export type SidekickAPISchemaPlanRemoveIndexStep = {
  type: 'remove-index';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

export type SidekickAPISchemaPlanUniqueStep = {
  type: 'unique';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

export type SidekickAPISchemaPlanRemoveUniqueStep = {
  type: 'remove-unique';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

export type SidekickAPISchemaPlanRequiredStep = {
  type: 'required';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

export type SidekickAPISchemaPlanRemoveRequiredStep = {
  type: 'remove-required';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

export type SidekickAPISchemaPlanCheckDataTypeStep = {
  type: 'check-data-type';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
  checkedDataType: SidekickDBCheckedDataType;
};

export type SidekickAPISchemaPlanRemoveDataTypeStep = {
  type: 'remove-data-type';
  friendlyDescription: string;
  attrId: string;
  forwardIdentity: SidekickDBIdent;
};

type SidekickBackgroundSchemaBaseJob = {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  status: 'completed' | 'waiting' | 'processing' | 'errored';
  workEstimate: number | null;
  workCompleted: number | null;
  error?:
    | 'invalid-triple-error'
    | 'invalid-attr-state-error'
    | 'triple-not-unique-error'
    | 'triple-too-large-error'
    | 'missing-required-error'
    | 'unexpected-error';
  invalidTriplesSample?: {
    entityId: string;
    value: any;
    jsonType:
      | 'string'
      | 'number'
      | 'boolean'
      | 'null'
      | 'object'
      | 'array'
      | 'date';
  }[];
};

type SidekickBackgroundSchemaBaseJobWithInvalidTriples =
  SidekickBackgroundSchemaBaseJob & {
    invalidTriplesSample?: {
      entityId: string;
      value: any;
      jsonType:
        | 'string'
        | 'number'
        | 'boolean'
        | 'null'
        | 'object'
        | 'array'
        | 'date';
    }[];
  };

export interface SidekickBackgroundSchemaRemoveDataTypeJob
  extends SidekickBackgroundSchemaBaseJob {
  type: 'remove-data-type';
}

export interface SidekickBackgroundSchemaCheckDataTypeJob
  extends SidekickBackgroundSchemaBaseJobWithInvalidTriples {
  type: 'check-data-type';
  checkedDataType: SidekickDBCheckedDataType;
}

export interface SidekickBackgroundSchemaAddIndexJob
  extends SidekickBackgroundSchemaBaseJobWithInvalidTriples {
  type: 'index';
}

export interface SidekickBackgroundSchemaRemoveIndexJob
  extends SidekickBackgroundSchemaBaseJob {
  type: 'remove-index';
}

export interface SidekickBackgroundSchemaAddUniqueJob
  extends SidekickBackgroundSchemaBaseJobWithInvalidTriples {
  type: 'unique';
  invalidUniqueValue?: any;
}

export interface SidekickBackgroundSchemaRemoveUniqueJob
  extends SidekickBackgroundSchemaBaseJob {
  type: 'remove-unique';
}

export interface SidekickBackgroundSchemaAddRequiredJob
  extends SidekickBackgroundSchemaBaseJobWithInvalidTriples {
  type: 'required';
}

export interface SidekickBackgroundSchemaRemoveRequiredJob
  extends SidekickBackgroundSchemaBaseJob {
  type: 'remove-required';
}

export type SidekickAPISchemaPlanStep =
  | SidekickAPISchemaPlanAddAttrStep
  | SidekickAPISchemaPlanDeleteAttrStep
  | SidekickAPISchemaPlanUpdateAttrStep
  | SidekickAPISchemaPlanIndexStep
  | SidekickAPISchemaPlanRemoveIndexStep
  | SidekickAPISchemaPlanUniqueStep
  | SidekickAPISchemaPlanRemoveUniqueStep
  | SidekickAPISchemaPlanRequiredStep
  | SidekickAPISchemaPlanRemoveRequiredStep
  | SidekickAPISchemaPlanCheckDataTypeStep
  | SidekickAPISchemaPlanRemoveDataTypeStep;

type BackgroundJobByStep = {
  index: SidekickBackgroundSchemaAddIndexJob;
  'remove-index': SidekickBackgroundSchemaRemoveIndexJob;
  unique: SidekickBackgroundSchemaAddUniqueJob;
  'remove-unique': SidekickBackgroundSchemaRemoveUniqueJob;
  required: SidekickBackgroundSchemaAddRequiredJob;
  'remove-required': SidekickBackgroundSchemaRemoveRequiredJob;
  'check-data-type': SidekickBackgroundSchemaCheckDataTypeJob;
  'remove-data-type': SidekickBackgroundSchemaRemoveDataTypeJob;
};

// Adds the proper flavor of the backgroundJob type to the steps
// that run in the background
export type WithBackgroundJob<P extends { type: string }> =
  P['type'] extends keyof BackgroundJobByStep
    ? P & { backgroundJob: BackgroundJobByStep[P['type']] }
    : P;

export type SidekickAPISchemaPushAddAttrStep =
  WithBackgroundJob<SidekickAPISchemaPlanAddAttrStep>;

export type SidekickAPISchemaPushUpdateAttrStep =
  WithBackgroundJob<SidekickAPISchemaPlanUpdateAttrStep>;

export type SidekickAPISchemaPushIndexStep =
  WithBackgroundJob<SidekickAPISchemaPlanIndexStep>;

export type SidekickAPISchemaPushRemoveIndexStep =
  WithBackgroundJob<SidekickAPISchemaPlanRemoveIndexStep>;

export type SidekickAPISchemaPushUniqueStep =
  WithBackgroundJob<SidekickAPISchemaPlanUniqueStep>;

export type SidekickAPISchemaPushRemoveUniqueStep =
  WithBackgroundJob<SidekickAPISchemaPlanRemoveUniqueStep>;

export type SidekickAPISchemaPushRequiredStep =
  WithBackgroundJob<SidekickAPISchemaPlanRequiredStep>;

export type SidekickAPISchemaPushRemoveRequiredStep =
  WithBackgroundJob<SidekickAPISchemaPlanRemoveRequiredStep>;

export type SidekickAPISchemaPushCheckDataTypeStep =
  WithBackgroundJob<SidekickAPISchemaPlanCheckDataTypeStep>;

export type SidekickAPISchemaPushRemoveDataTypeStep =
  WithBackgroundJob<SidekickAPISchemaPlanRemoveDataTypeStep>;

export type SidekickAPISchemaPushStep =
  | SidekickAPISchemaPushAddAttrStep
  | SidekickAPISchemaPushUpdateAttrStep
  | SidekickAPISchemaPushIndexStep
  | SidekickAPISchemaPushRemoveIndexStep
  | SidekickAPISchemaPushUniqueStep
  | SidekickAPISchemaPushRemoveUniqueStep
  | SidekickAPISchemaPushRequiredStep
  | SidekickAPISchemaPushRemoveRequiredStep
  | SidekickAPISchemaPushCheckDataTypeStep
  | SidekickAPISchemaPushRemoveDataTypeStep;

function attrDefToCodeString([name, attr]: [
  string,
  DataAttrDef<string, boolean, boolean>,
]) {
  const type =
    (attr.metadata.derivedType as any)?.type || attr.valueType || 'any';
  const unique = attr.config.unique ? '.unique()' : '';
  const index = attr.config.indexed ? '.indexed()' : '';
  const required = attr.required ? '' : '.optional()';
  return `${formatKey(name)}: i.${type}()${unique}${index}${required}`;
}

function entityDefToCodeStr(
  name: string,
  edef: EntityDef<
    AttrsDefs,
    Record<string, LinkAttrDef<CardinalityKind, string>>,
    any
  >,
) {
  const attrBlock = joinWithTrailingSep(
    sortedEntries(edef.attrs).map(attrDefToCodeString),
    ',\n',
    ',',
  );

  // a block of code for each entity
  return `${formatKey(name)}: i.entity({${attrBlock.length ? '\n' : ''}${indentLines(attrBlock, 2)}${attrBlock.length ? '\n' : ''}})`;
}

export function identEtype(ident: SidekickDBIdent) {
  return ident[1];
}

export function identLabel(ident: SidekickDBIdent) {
  return ident[2];
}

export function identName(ident: SidekickDBIdent) {
  return `${identEtype(ident)}.${identLabel(ident)}`;
}

export function attrFwdLabel(attr: SidekickDBAttr) {
  return attr['forward-identity']?.[2];
}

export function attrFwdEtype(attr: SidekickDBAttr) {
  return attr['forward-identity']?.[1];
}

export function attrRevLabel(attr: SidekickDBAttr) {
  return attr['reverse-identity']?.[2];
}

export function attrRevEtype(attr: SidekickDBAttr) {
  return attr['reverse-identity']?.[1];
}

export function attrFwdName(attr: SidekickDBAttr) {
  return `${attrFwdEtype(attr)}.${attrFwdLabel(attr)}`;
}

export function attrRevName(attr: SidekickDBAttr) {
  if (attr['reverse-identity']) {
    return `${attrRevEtype(attr)}.${attrRevLabel(attr)}`;
  }
}

function roomDefToCodeStr(room: RoomsDef[string]) {
  let ret = '{';

  if (room.presence) {
    ret += `\n${indentLines(entityDefToCodeStr('presence', room.presence), 4)},`;
  }

  if (room.topics) {
    ret += `\n    "topics": {`;

    for (const [topicName, topicConfig] of Object.entries(room.topics)) {
      ret += `\n${indentLines(entityDefToCodeStr(topicName, topicConfig), 6)},`;
    }
    ret += `\n    }`;
  }

  ret += ret === '{' ? '}' : '\n  }';

  return ret;
}

function roomsCodeStr(rooms: RoomsDef) {
  let ret = '{';

  for (const [roomType, roomDef] of Object.entries(rooms)) {
    ret += `\n  ${formatKey(roomType)}: ${roomDefToCodeStr(roomDef)},`;
  }
  ret += ret === '{' ? '}' : '\n}';

  return ret;
}

export function generateSchemaTypescriptFile(
  prevSchema: GenericSchemaDef | null | undefined,
  newSchema: GenericSchemaDef,
  sidekickModuleName: string,
): string {
  // entities
  const entitiesEntriesCode = joinWithTrailingSep(
    sortedEntries(newSchema.entities).map(([etype, entityDef]) =>
      entityDefToCodeStr(etype, entityDef),
    ),
    ',\n',
    ',',
  );

  const entitiesObjCode = `{\n${indentLines(entitiesEntriesCode, 2)}\n}`;

  const linksEntriesCode = JSON.stringify(newSchema.links, null, 2).trim();

  // rooms
  const rooms = prevSchema?.rooms || {};
  const roomsCode = roomsCodeStr(rooms);
  const kv = (k: string, v: string) => {
    return indentLines(`${k}: ${v}`, 2);
  };

  const code = `// Docs: https://sidekickdb.co/docs/modeling-data

import { i } from "${sidekickModuleName ?? '@sidekickdb/core'}";

const _schema = i.schema({
${kv('entities', entitiesObjCode)},
${kv('links', linksEntriesCode)},
${kv('rooms', roomsCode)}
});

// This helps TypeScript display nicer intellisense
type _AppSchema = typeof _schema;
interface AppSchema extends _AppSchema {}
const schema: AppSchema = _schema;

export type { AppSchema }
export default schema;
`;

  return code;
}

export class SchemaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaValidationError';
  }
}

export function collectSystemCatalogIdentNames(currentAttrs: SidekickDBAttr[]) {
  const allSystemIdents = currentAttrs
    .filter((attr) => attr.catalog === 'system')
    .flatMap((attr) =>
      [attr['forward-identity'], attr['reverse-identity']].filter(Boolean),
    )
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  let res: Record<string, Set<string>> = {};

  for (const [_, etype, label] of allSystemIdents) {
    res[etype] = res[etype] || new Set();
    res[etype].add(label);
  }

  return res;
}

export const validateSchema = (
  schema: GenericSchemaDef,
  systemCatalogIdentNames: Record<string, Set<string>>,
) => {
  const entityNames = Object.keys(schema.entities);

  for (const [etype, entityDef] of Object.entries(schema.entities)) {
    if (!etype.startsWith('$')) continue;
    if (!systemCatalogIdentNames[etype]) {
      throw new SchemaValidationError(
        'The $ keyword is reserved for system namespaces.' +
          `\nYou can't create '${etype}'. Perhaps call it '${etype.slice(1)}' instead?`,
      );
    }
    for (const [attrName, attrDef] of Object.entries(entityDef.attrs)) {
      if (systemCatalogIdentNames[etype].has(attrName)) {
        continue;
      }
      if (attrDef.required) {
        throw new SchemaValidationError(
          `The '${etype}' namespace is managed by the system and can't modify required constraints yet.` +
            `\nMake sure to set ${etype}.${attrName} as optional.` +
            `\n i.e { ${attrName}: i.${attrDef.valueType}().optional() }`,
        );
      }
    }
  }

  for (const link of Object.values(schema.links)) {
    if (
      systemCatalogIdentNames[link.forward.on] &&
      !systemCatalogIdentNames[link.forward.on].has(link.forward.label) &&
      link.forward.required
    ) {
      throw new SchemaValidationError(
        `The ${link.forward.on} namespace is managed by the system and can't modify required constraints yet.` +
          `\nMake sure to set ${link.forward.on}${link.forward.label} as 'optional'.` +
          `\n i.e { 'on': '${link.forward.on}', 'label': ${link.forward.label}, 'required': false }`,
      );
    }

    if (link.forward.has === 'many' && link.forward.onDelete === 'cascade') {
      throw new SchemaValidationError(
        `${link.forward.on}${link.forward.label} -> ${link.reverse.on}${link.reverse.label} has onDelete: "cascade" with has: "many"`,
      );
    }
    if (link.reverse.has === 'many' && link.reverse.onDelete === 'cascade') {
      throw new SchemaValidationError(
        `${link.forward.on}${link.forward.label} -> ${link.reverse.on}${link.reverse.label} has onDelete: "cascade" with has: "many"`,
      );
    }

    const linkDisplay = `${link.forward.on}${link.forward.label} -> ${link.reverse.on}${link.reverse.label}`;
    if (!entityNames.includes(link.forward.on)) {
      throw new SchemaValidationError(
        `${linkDisplay} connects to non existing entity "${link.forward.on}".`,
      );
    }
    if (!entityNames.includes(link.reverse.on)) {
      throw new SchemaValidationError(
        `${linkDisplay} connects to non existing entity "${link.forward.on}".`,
      );
    }
  }
};
