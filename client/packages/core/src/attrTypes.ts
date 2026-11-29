type id = string;
type etype = string;
type label = string;

export type SidekickDBIdent = [id, etype, label];

export type SidekickDBInferredType = 'number' | 'string' | 'boolean' | 'json';

export type SidekickDBCheckedDataType =
  | 'number'
  | 'string'
  | 'boolean'
  | 'date';

export type SidekickDBAttrOnDelete = 'cascade';

export type SidekickDBAttr = {
  id: string;
  'value-type': 'blob' | 'ref';
  cardinality: 'many' | 'one';
  'forward-identity': SidekickDBIdent;
  'reverse-identity'?: SidekickDBIdent | null | undefined;
  'unique?': boolean;
  'index?': boolean;
  'required?': boolean;
  'inferred-types': SidekickDBInferredType[] | null;
  catalog: 'system' | 'user';
  'on-delete'?: SidekickDBAttrOnDelete | null | undefined;
  'on-delete-reverse'?: SidekickDBAttrOnDelete | null | undefined;
  'checked-data-type'?: SidekickDBCheckedDataType | null | undefined;
  'indexing?'?: boolean;
  'setting-unique?'?: boolean;
};
