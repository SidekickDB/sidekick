import React from 'react';
import { id, SidekickReactWebDatabase, tx } from '@sidekickdb/react';
import {
  TextareaHTMLAttributes,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Autocomplete } from '@base-ui/react/autocomplete';
import { ActionForm } from '@lib/components/ui';
// SidekickDB: controls from ./controls (Base UI shadcn/ui components).
import {
  ActionButton,
  Button,
  Checkbox,
  CodeEditor,
  ComboboxInput,
  ComboboxList,
  Input,
  Label,
  Select,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './controls';
import { SchemaAttr, SchemaNamespace, SchemaNamespaceMap } from '@lib/types';
import { errorToast, successToast } from '@lib/components/toast';
import {
  ClockIcon,
  InfoIcon,
  RefreshCwIcon,
  SettingsIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react';
import { validate } from 'uuid';
import { useExplorerProps } from '.';

type FieldType = 'string' | 'number' | 'boolean' | 'json';
type FieldTypeOption = { value: FieldType; label: string };

const fieldTypeOptions: FieldTypeOption[] = [
  { value: 'string', label: 'string' },
  { value: 'number', label: 'number' },
  { value: 'boolean', label: 'boolean' },
  { value: 'json', label: 'json' },
];

interface ResizingTextAreaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  onSave?: () => void;
}

function ResizingTextArea({
  onSave,
  onChange,
  onKeyDown,
  ...props
}: ResizingTextAreaProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const autoResize = (element: HTMLTextAreaElement) => {
    // Capture the scroll position before resizing
    const scrollContainer = element.closest('.overflow-y-auto');
    const scrollTop = scrollContainer?.scrollTop || 0;

    // Resize the textarea
    element.style.height = 'auto';
    element.style.height = element.scrollHeight + 'px';

    // Restore scroll position
    if (scrollContainer) {
      scrollContainer.scrollTop = scrollTop;
    }
  };

  useEffect(() => {
    if (textareaRef.current) {
      autoResize(textareaRef.current);
      if (textareaRef.current) {
        autoResize(textareaRef.current);
      }
    }
  }, [props.value]);

  return (
    <Textarea
      ref={textareaRef}
      className="min-h-[34px] flex-1 resize-none overflow-hidden py-1"
      rows={1}
      placeholder="hello world (Shift+Enter for new line)"
      {...props}
      onChange={(e) => {
        onChange?.(e);
        autoResize(e.target);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && onSave) {
          e.preventDefault();
          onSave();
        }
        onKeyDown?.(e);
      }}
    />
  );
}

const defaultValueByType: Record<FieldType, any> = {
  string: '',
  number: 0,
  boolean: false,
  json: {},
};

function validFieldTypeOptions(checkedDataType?: string): FieldTypeOption[] {
  if (!checkedDataType) {
    return fieldTypeOptions;
  }

  if (checkedDataType === 'date') {
    return fieldTypeOptions.filter(
      (opt) => opt.value === 'string' || opt.value === 'number',
    );
  }

  return fieldTypeOptions.filter((opt) => opt.value === checkedDataType);
}

// returns true if value is an object or array (but not null)
const isJsonObject = (value: any) => !!value && typeof value === 'object';

function isValidJson(value: any) {
  try {
    JSON.parse(value);
    return true;
  } catch (e) {
    return false;
  }
}

function tryJsonParse(value: any) {
  try {
    return JSON.parse(value);
  } catch (e) {
    return value;
  }
}

function getAppropriateFieldType(attr: SchemaAttr, value: any): FieldType {
  // Use the checkedDatatype if it's set
  if (attr.checkedDataType) {
    if (attr.checkedDataType === 'date') {
      return 'string';
    }
    return attr.checkedDataType;
  }

  if (value != null) {
    // if object or array, label as "json" for now
    const t = isJsonObject(value) ? 'json' : typeof value;
    // defaults to 'string' type (fieldTypeOptions[0])
    const option = fieldTypeOptions.find((opt) => opt.value === t);

    if (option) {
      return option.value;
    }
  }

  // For nulls we guess the based on what we could infer from previous values
  // for this attribute
  if (attr.inferredTypes?.length) {
    return attr.inferredTypes[0];
  }

  // Fallback to the first option
  return fieldTypeOptions[0].value;
}

export function parseFieldValue(value: any, type: FieldType) {
  // Preserve null regardless of type
  if (value === null) {
    return null;
  }

  if (type === 'number') {
    const text = String(value);
    const number = Number(text);
    if (text.trim() !== '' && Number.isFinite(number)) {
      return number;
    }
    const cleaned = text.replace(/[^\d.-]/g, '');
    if (
      cleaned === '' ||
      cleaned === '-' ||
      cleaned === '.' ||
      cleaned === '-.'
    ) {
      return cleaned;
    }
    const match = cleaned.match(/^(-?\d*\.?\d*)\.?$/);
    return match ? Number(match[0]) : '';
  } else if (type === 'boolean') {
    return value === 'true';
  } else if (type === 'string') {
    return isJsonObject(value) ? JSON.stringify(value) : String(value);
  } else if (type === 'json') {
    return tryJsonParse(value);
  }

  return value;
}

function uuidValidate(uuid: string): string | null {
  return validate(uuid) ? null : 'Invalid UUID.';
}

const REQUIRED_FIELD_ERROR = 'This field is required.';

function isEmptyRequiredBlobValue(type: FieldType, value: any): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  switch (type) {
    case 'string':
      return String(value).trim() === '';
    case 'number':
      if (value === '') {
        return true;
      }
      if (typeof value === 'string') {
        return value === '-' || value === '.' || value === '-.';
      }
      return false;
    case 'boolean':
    case 'json':
      return false;
    default:
      return false;
  }
}

function getEffectiveRefLinkCount(
  item: Record<string, any>,
  attrName: string,
  refUpdatesForAttr:
    | Record<string, { action: 'link' | 'unlink'; item: any }>
    | undefined,
): number {
  const existingCount = (item[attrName] || []).filter(
    (x: any) => refUpdatesForAttr?.[x.id]?.action !== 'unlink',
  ).length;
  const newLinkCount = Object.values(refUpdatesForAttr || {}).filter(
    (v) => v.action === 'link',
  ).length;
  return existingCount + newLinkCount;
}

// SidekickDB: exported for the components harness (app/explorer-parts.tsx).
export function RefItemTooltip({
  db,
  namespace,
  item,
}: {
  db: SidekickReactWebDatabase<any>;
  namespace: SchemaNamespaceMap;
  item: Record<string, any>;
}) {
  const [open, setOpen] = useState(false);
  const [loadObject, setLoadObject] = useState(false);

  const { data, isLoading } = db.useQuery(
    open || loadObject
      ? { [namespace.name]: { $: { where: { id: item.id } } } }
      : null,
  );

  return (
    // SidekickDB: Base UI tooltip, opened by the button.
    <Tooltip open={open}>
      <TooltipTrigger
        delay={0}
        onMouseEnter={() => setLoadObject(true)}
        onTouchStart={() => setLoadObject(true)}
        render={
          <Button
            size="mini"
            variant="subtle"
            aria-label="Show row"
            onClick={() => setOpen((v) => !v)}
          />
        }
      >
        <InfoIcon />
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-none p-0">
        <div className="relative">
          <div
            className="max-w-md overflow-auto p-2 font-mono text-xs whitespace-pre"
            style={{
              maxHeight: `var(--available-height)`,
            }}
          >
            {JSON.stringify(data?.[namespace.name]?.[0] || item, null, 2)}
          </div>
          {isLoading ? (
            <div className="absolute top-0 right-0 animate-spin p-2 opacity-50">
              <SettingsIcon size={12} />
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

function LinkComboboxItem({
  q,
  option,
  uniqueAttrs,
  filterableAttrs,
  onPick,
  pressedRowRef,
}: {
  q: string;
  option: any;
  uniqueAttrs: SchemaAttr[];
  filterableAttrs: SchemaAttr[];
  onPick: () => void;
  pressedRowRef: React.MutableRefObject<Element | null>;
}) {
  return (
    // SidekickDB: Enter on the highlighted row clicks it, as a pointer does.
    // A press that starts elsewhere and is released on the highlighted row
    // fires no click on it, but Base UI picks the row on that release, so it
    // links the row here too. Only the primary pointer counts, as in Base
    // UI's own item: a second finger must not change the row.
    <Autocomplete.Item
      value={option}
      onClick={onPick}
      onPointerDown={(e) => {
        if (!e.isPrimary) return;
        pressedRowRef.current = e.currentTarget;
      }}
      onMouseUp={(e) => {
        const pressedHere = pressedRowRef.current === e.currentTarget;
        pressedRowRef.current = null;
        if (
          e.button === 0 &&
          !pressedHere &&
          e.currentTarget.hasAttribute('data-highlighted')
        ) {
          onPick();
        }
      }}
      className="data-highlighted:bg-accent data-highlighted:text-accent-foreground relative flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1 text-sm outline-hidden select-none"
    >
      <Tooltip>
        <TooltipTrigger delay={0} render={<div className="min-w-0" />}>
          <div>
            <code>{option.id}</code>
          </div>
          <div className="truncate">
            {filterableAttrs
              .filter(
                (a) =>
                  option.hasOwnProperty(a.name) &&
                  !a.isUniq &&
                  q &&
                  JSON.stringify(option[a.name])
                    .toLowerCase()
                    .indexOf(q.toLowerCase()) !== -1,
              )
              .slice(0, 3)
              .map((a) => (
                <div key={a.id}>
                  <span className="font-medium">{a.name}</span>:{' '}
                  {JSON.stringify(option[a.name])}
                </div>
              ))}
            {uniqueAttrs
              .filter((a) => option.hasOwnProperty(a.name))
              .slice(0, 3)
              .map((a) => (
                <div key={a.id}>
                  <span className="font-medium">{a.name}</span>:{' '}
                  {JSON.stringify(option[a.name])}
                </div>
              ))}
          </div>
        </TooltipTrigger>
        <TooltipContent className="max-w-none p-0">
          <div
            className="max-w-md overflow-auto p-2 font-mono text-xs whitespace-pre"
            style={{
              maxHeight: `var(--available-height)`,
            }}
          >
            {JSON.stringify(option, null, 2)}
          </div>
        </TooltipContent>
      </Tooltip>
    </Autocomplete.Item>
  );
}

// SidekickDB: exported for the components harness (app/explorer-parts.tsx).
export function LinkCombobox({
  db,
  namespace,
  onLinkRef,
  ignoreIds,
  onClose,
}: {
  db: SidekickReactWebDatabase<any>;
  namespace: SchemaNamespaceMap;
  onLinkRef: (item: any) => void;
  ignoreIds: Set<string>;
  onClose: () => void;
}) {
  const [q, setq] = useState('');

  const { uniqueAttrs, filterableAttrs } = useMemo(() => {
    const uniqueAttrs: SchemaAttr[] = [];
    const filterableAttrs: SchemaAttr[] = [];
    for (const [_k, attr] of Object.entries(namespace.attrs)) {
      if (attr.isUniq && attr.name !== 'id' && attr.type === 'blob') {
        uniqueAttrs.push(attr);
      }
      if (
        attr.isIndex &&
        (attr.checkedDataType === 'string' || attr.checkedDataType === 'number')
      ) {
        filterableAttrs.push(attr);
      }
    }
    return { uniqueAttrs, filterableAttrs };
  }, [namespace.attrs]);

  const query = useMemo(() => {
    const clauses: any[] = [{ $entityIdStartsWith: q }];
    let numVal;
    try {
      const num = JSON.parse(q);
      if (typeof num === 'number') {
        numVal = num;
      }
    } catch (e) {}

    for (const attr of filterableAttrs) {
      if (attr.checkedDataType === 'string' && q.trim()) {
        clauses.push({ [attr.name]: { $ilike: `%${q.trim()}%` } });
      }
      if (attr.checkedDataType === 'number' && numVal != null) {
        clauses.push({ [attr.name]: numVal });
      }
    }
    for (const attr of uniqueAttrs) {
      if (!attr.checkedDataType) {
        clauses.push({ [attr.name]: q });
        if (numVal != null) {
          clauses.push({ [attr.name]: numVal });
        }
      }
    }
    return {
      [namespace.name]: {
        $: {
          where: {
            or: clauses,
          },
          limit: 20,
        },
      },
    };
  }, [namespace.name, filterableAttrs, q]);

  const { data, isLoading } = db.useQuery(query);

  const options = data?.[namespace.name]?.filter((o) => !ignoreIds.has(o.id));

  const searchRef = useRef<HTMLDivElement>(null);
  // The row a press started on, if any (see LinkComboboxItem).
  const pressedRowRef = useRef<Element | null>(null);

  return (
    <div
      ref={searchRef}
      className="relative mt-1 w-full"
      onPointerDownCapture={(e) => {
        if (e.isPrimary) pressedRowRef.current = null;
      }}
    >
      {/* SidekickDB: Base UI Autocomplete instead of Headless UI's
          Combobox. The list sits under the input, inside the dialog, as
          before: an inline list that is always open, unfiltered (the query
          does the searching). As with Headless UI, the first row is
          highlighted as soon as the list shows, so Enter links it. */}
      <Autocomplete.Root
        inline
        open
        autoHighlight="always"
        mode="none"
        items={options || []}
        itemToStringValue={(o: any) => o.id}
        value={q}
        onValueChange={(v, details) => {
          // Picking a row is handled by the row itself.
          if (details.reason !== 'item-press') setq(v);
        }}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <ComboboxInput
          autoFocus={true}
          showTrigger={false}
          // The first Escape closes the search, not the dialog around it.
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onClose();
            }
          }}
          // An inline combobox is never dismissed: leaving the search (a
          // click elsewhere, or Tab) closes it, as before.
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null;
            if (!next || !searchRef.current?.contains(next)) onClose();
          }}
          className="w-full"
          placeholder={`Search ${namespace.name}...`}
        />
        <ComboboxList className="bg-popover text-popover-foreground ring-foreground/10 absolute left-0 z-10 mt-1 max-h-[25vh] w-full rounded-lg shadow-md ring-1 data-empty:hidden">
          {(o: any) => (
            <LinkComboboxItem
              key={o.id}
              q={q}
              option={o}
              uniqueAttrs={uniqueAttrs}
              filterableAttrs={filterableAttrs}
              pressedRowRef={pressedRowRef}
              onPick={() => {
                onLinkRef(o);
                setq('');
                onClose();
              }}
            />
          )}
        </ComboboxList>
        {options?.length || isLoading ? null : (
          <div className="bg-popover text-popover-foreground absolute left-0 z-10 mt-1 w-full rounded-lg p-2 text-sm">
            No matching rows in <code>{namespace.name}</code>
          </div>
        )}
      </Autocomplete.Root>
    </div>
  );
}

function RefItem({
  db,
  item,
  attr,
  namespace,
  refUpdates,
  handleLinkRef,
  handleUnlinkRef,
}: {
  db: SidekickReactWebDatabase<any>;
  item: Record<string, any>;
  attr: SchemaAttr;
  namespace: SchemaNamespaceMap;
  refUpdates: null | Record<string, { action: 'link' | 'unlink'; item: any }>;
  handleLinkRef: (attr: SchemaAttr, item: any) => void;
  handleUnlinkRef: (attr: SchemaAttr, id: string) => void;
}) {
  const [showAddLink, setShowAddLink] = useState(false);
  const searchIgnoreIds = useMemo(() => {
    const res: Set<string> = new Set();
    for (const [k] of Object.entries(refUpdates || {})) {
      res.add(k);
    }
    for (const linkItem of item[attr.name] || []) {
      res.add(linkItem.id);
    }
    return res;
  }, [item[attr.name], refUpdates]);

  const cardinality = attr.cardinality;
  const hasLink = item[attr.name]?.length > 0;

  return (
    <>
      {item[attr.name]?.map((x: any) => {
        const markedForUnlink = refUpdates?.[x.id]?.action === 'unlink';
        return (
          <div key={x.id}>
            <code className={markedForUnlink ? 'line-through' : ''}>
              {x.id}
            </code>
            <RefItemTooltip db={db} namespace={namespace} item={x} />
            <Button
              title={markedForUnlink ? 'Undo' : 'Unlink'}
              type="link"
              size="mini"
              variant={markedForUnlink ? 'subtle' : 'destructive'}
              className="border-none"
              onClick={() =>
                markedForUnlink
                  ? handleLinkRef(attr, x)
                  : handleUnlinkRef(attr, x.id)
              }
            >
              {markedForUnlink ? <Undo2Icon /> : <Trash2Icon />}
            </Button>
          </div>
        );
      })}
      {Object.entries(refUpdates || {}).map(([id, { action, item }]) => {
        if (action !== 'link') {
          return;
        }

        return (
          <div key={id}>
            <code>{id}</code>
            <RefItemTooltip db={db} namespace={namespace} item={item} />
            <Button
              title={'Remove'}
              type="link"
              size="mini"
              variant={'destructive'}
              className="border-none"
              onClick={() => handleUnlinkRef(attr, id)}
            >
              <Trash2Icon />
            </Button>
          </div>
        );
      })}
      {showAddLink ? (
        <LinkCombobox
          namespace={namespace}
          onLinkRef={(item) => handleLinkRef(attr, item)}
          db={db}
          ignoreIds={searchIgnoreIds}
          onClose={() => setShowAddLink(false)}
        />
      ) : (
        <Button variant="secondary" onClick={() => setShowAddLink(true)}>
          {cardinality === 'many' || !hasLink ? 'Add link' : 'Replace link'}
        </Button>
      )}
    </>
  );
}

const isEditableBlobAttr = (namespace: SchemaNamespace, attr: SchemaAttr) => {
  switch (namespace.name) {
    case '$files': {
      return attr.type === 'blob' && attr.name === 'path';
    }
    case '$streams': {
      return false;
    }
    default: {
      return attr.type === 'blob';
    }
  }
};

const isEditableRefAttr = (attr: SchemaAttr) => {
  switch (attr.namespace) {
    case '$streams': {
      return false;
    }
    default: {
      return attr.type === 'ref';
    }
  }
};

export function isEditableExplorerAttr(
  namespace: SchemaNamespace,
  attr: SchemaAttr,
) {
  if (attr.name === 'id') {
    return false;
  }
  return (
    isEditableBlobAttr(namespace, attr) ||
    (attr.type === 'ref' && isEditableRefAttr(attr))
  );
}

function scrollFieldSectionIntoView(
  section: HTMLElement,
  scrollParent: HTMLElement | null,
) {
  if (scrollParent) {
    const parentRect = scrollParent.getBoundingClientRect();
    const sectionRect = section.getBoundingClientRect();
    scrollParent.scrollTop +=
      sectionRect.top -
      parentRect.top -
      (parentRect.height - sectionRect.height) / 2;
    return;
  }
  section.scrollIntoView({ block: 'center', inline: 'nearest' });
}

export function EditRowDialog({
  db,
  namespace,
  item,
  onClose,
  focusAttr,
}: {
  db: SidekickReactWebDatabase<any>;
  namespace: SchemaNamespace;
  item: Record<string, any>;
  onClose: () => void;
  focusAttr?: string;
}) {
  const op: 'edit' | 'add' = item.id ? 'edit' : 'add';
  const explorerProps = useExplorerProps();
  const formBodyRef = useRef<HTMLDivElement>(null);
  const fieldSectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const setFieldSectionRef = (name: string) => (el: HTMLDivElement | null) => {
    fieldSectionRefs.current[name] = el;
  };
  const [pendingFocusField, setPendingFocusField] = useState<string | null>(
    null,
  );

  const editableBlobAttrs: SchemaAttr[] = [];
  const editableRefAttrs: SchemaAttr[] = [];

  for (const a of namespace.attrs) {
    if (a.name !== 'id') {
      if (isEditableBlobAttr(namespace, a)) {
        editableBlobAttrs.push(a);
      }
      if (a.type === 'ref' && isEditableRefAttr(a)) {
        editableRefAttrs.push(a);
      }
    }
  }

  const currentBlobs = editableBlobAttrs.reduce(
    (acc, attr) => {
      const val = item[attr.name];
      const t = getAppropriateFieldType(attr, val);

      const defaultValue =
        op === 'add' ? (attr.isRequired ? defaultValueByType[t] : null) : val;

      return {
        ...acc,
        [attr.name]: {
          type: t,
          value: defaultValue,
          error: null,
        },
      };
    },
    {} as Record<string, { type: FieldType; value: any; error: string | null }>,
  );

  const [blobUpdates, setUpdatedBlobValues] = useState<Record<string, any>>({
    ...currentBlobs,
    ...(op === 'add' ? { id: { type: 'string', value: id() } } : {}),
  });

  const [refUpdates, setRefUpdates] = useState<
    // Map of attr-name -> id -> add or remove
    Record<string, Record<string, { item: any; action: 'link' | 'unlink' }>>
  >({});

  const [jsonUpdates, setJsonUpdates] = useState<Record<string, any>>({});
  const [refFieldErrors, setRefFieldErrors] = useState<
    Record<string, string | null>
  >({});
  const [nullFields, setNullFields] = useState<Record<string, boolean>>(
    editableBlobAttrs.reduce((acc, attr) => {
      // Don't set nullFields for new rows
      return {
        ...acc,
        [attr.name]:
          op === 'edit'
            ? item[attr.name] === null || item[attr.name] === undefined
            : blobUpdates[attr.name].value === null,
      };
    }, {}),
  );

  const hasRefFieldErrors = Object.values(refFieldErrors).some(Boolean);
  const hasFormErrors =
    Object.values(blobUpdates).some((u) => !!u.error) || hasRefFieldErrors;
  const [shouldDisplayErrors, setShouldDisplayErrors] = useState(false);

  const shouldAutoFocus = (fieldName: string) => focusAttr === fieldName;

  useLayoutEffect(() => {
    if (!focusAttr) {
      return;
    }
    const section = fieldSectionRefs.current[focusAttr];
    if (section) {
      scrollFieldSectionIntoView(section, formBodyRef.current);
    }
    const field = blobUpdates[focusAttr];
    if (field?.type === 'boolean' && !nullFields[focusAttr]) {
      section?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    }
  }, [focusAttr, blobUpdates, nullFields]);

  useLayoutEffect(() => {
    if (!pendingFocusField) {
      return;
    }
    const section = fieldSectionRefs.current[pendingFocusField];
    if (section) {
      scrollFieldSectionIntoView(section, formBodyRef.current);
      section.querySelector<HTMLElement>('input, textarea')?.focus();
    }
    setPendingFocusField(null);
  }, [pendingFocusField, nullFields]);

  const handleResetForm = () => {
    setRefUpdates({});
    setRefFieldErrors({});

    // Reset the blobUpdates to the original values
    setUpdatedBlobValues({ ...currentBlobs });

    // Reset the nullFields state based on the original item
    setNullFields(
      editableBlobAttrs.reduce((acc, attr) => {
        return {
          ...acc,
          [attr.name]:
            op === 'edit'
              ? item[attr.name] === null || item[attr.name] === undefined
              : false,
        };
      }, {}),
    );

    // Also reset any JSON updates to match the original values
    const resetJsonUpdates: Record<string, any> = {};
    editableBlobAttrs.forEach((attr) => {
      if (
        currentBlobs[attr.name]?.type === 'json' &&
        item[attr.name] !== undefined
      ) {
        resetJsonUpdates[attr.name] =
          item[attr.name] === null
            ? 'null'
            : JSON.stringify(item[attr.name], null, 2);
      }
    });
    setJsonUpdates(resetJsonUpdates);

    // Reset shouldDisplayErrors to clean state
    setShouldDisplayErrors(false);
  };

  const handleChangeFieldType = (field: string, type: FieldType) => {
    setUpdatedBlobValues((prev) => {
      const value = prev[field]?.value;

      return {
        ...prev,
        [field]: { type, value: parseFieldValue(value, type) },
      };
    });
  };

  const handleUpdateFieldValue = (
    field: string,
    value: any,
    validate?: (value: any) => string | null,
  ) => {
    let error = validate ? validate(value) : null;
    setUpdatedBlobValues((prev) => {
      const type = prev[field]?.type || 'string';
      if (!error && prev[field]?.error === REQUIRED_FIELD_ERROR) {
        error = null;
      }

      return {
        ...prev,
        [field]: {
          type,
          value: parseFieldValue(value, type),
          error,
        },
      };
    });
  };

  const handleUpdateJson = (field: string, value: any) => {
    setJsonUpdates((prev) => ({ ...prev, [field]: value }));

    setUpdatedBlobValues((prev) => {
      const current = prev[field] || {};

      if (value === '') {
        return {
          ...prev,
          [field]: { type: 'json', value: undefined, error: 'Invalid JSON' },
        };
      }

      if (isValidJson(value)) {
        return {
          ...prev,
          [field]: { type: 'json', value: JSON.parse(value), error: null },
        };
      }

      return {
        ...prev,
        [field]: { ...current, type: 'json', error: 'Invalid JSON' },
      };
    });
  };

  const handleNullToggle = (field: string, checked: boolean) => {
    setNullFields((prev) => ({ ...prev, [field]: checked }));
    const currentType = blobUpdates[field]?.type || 'string';

    if (checked) {
      setUpdatedBlobValues((prev) => ({
        ...prev,
        [field]: {
          type: currentType,
          value: null, // set field to null
          error: null,
        },
      }));

      if (currentType === 'json') {
        setJsonUpdates((prev) => ({ ...prev, [field]: 'null' }));
      }
    } else {
      setUpdatedBlobValues((prev) => ({
        ...prev,
        [field]: {
          type: currentType,
          value: defaultValueByType[currentType as FieldType], // set to default
          error: null,
        },
      }));

      if (currentType === 'json') {
        setJsonUpdates((prev) => ({ ...prev, [field]: '{}' }));
      }
      setPendingFocusField(field);
    }
  };

  const handleUnlinkRef = (attr: SchemaAttr, id: string) => {
    setRefUpdates((v) => {
      const existing = item[attr.name]?.find((x: any) => x.id === id);
      if (existing) {
        return {
          ...v,
          [attr.name]: {
            ...(v[attr.name] || {}),
            [id]: { action: 'unlink', item: null },
          },
        };
      }
      const { [id]: _, ...withoutId } = v[attr.name] || {};

      return {
        ...v,
        [attr.name]: withoutId,
      };
    });
  };

  const handleLinkRef = (attr: SchemaAttr, linkItem: any) => {
    setRefFieldErrors((prev) => {
      if (!prev[attr.name]) {
        return prev;
      }
      return { ...prev, [attr.name]: null };
    });
    setRefUpdates((v) => {
      const id = linkItem.id;
      const existing = v[attr.name]?.[id];
      // This is a undo
      if (existing && existing.action === 'unlink') {
        if (attr.cardinality === 'one') {
          const { [attr.name]: _, ...rest } = v;
          return rest;
        }
        const { [id]: _, ...withoutId } = v[attr.name];
        return {
          ...v,
          [attr.name]: withoutId,
        };
      }

      // Replace an existing link
      // Need to unlink the old one
      if (attr.cardinality === 'one' && item[attr.name]?.length) {
        const existingLink = item[attr.name][0];
        return {
          ...v,
          [attr.name]: {
            [id]: { action: 'link', item: linkItem },
            [existingLink.id]: { action: 'unlink', item: null },
          },
        };
      }

      // Add a new link
      return {
        ...v,
        [attr.name]: {
          ...(v[attr.name] || {}),
          [id]: { action: 'link', item: linkItem },
        },
      };
    });
  };

  const handleSaveRow = async () => {
    const requiredBlobErrors: Record<string, string> = {};
    const requiredRefErrors: Record<string, string> = {};

    for (const attr of editableBlobAttrs) {
      if (!attr.isRequired) {
        continue;
      }
      const field = blobUpdates[attr.name];
      if (
        nullFields[attr.name] ||
        isEmptyRequiredBlobValue(field?.type ?? 'string', field?.value)
      ) {
        requiredBlobErrors[attr.name] = REQUIRED_FIELD_ERROR;
      }
    }

    for (const attr of editableRefAttrs) {
      if (!attr.isRequired) {
        continue;
      }
      if (
        getEffectiveRefLinkCount(item, attr.name, refUpdates[attr.name]) === 0
      ) {
        requiredRefErrors[attr.name] = REQUIRED_FIELD_ERROR;
      }
    }

    const hasRequiredErrors =
      Object.keys(requiredBlobErrors).length > 0 ||
      Object.keys(requiredRefErrors).length > 0;
    const hasExistingErrors =
      Object.values(blobUpdates).some((u) => !!u.error) ||
      Object.values(refFieldErrors).some(Boolean);

    if (hasRequiredErrors || hasExistingErrors) {
      if (hasRequiredErrors) {
        setUpdatedBlobValues((prev) => {
          const next = { ...prev };
          for (const [field, error] of Object.entries(requiredBlobErrors)) {
            next[field] = { ...next[field], error };
          }
          return next;
        });
        setRefFieldErrors((prev) => ({ ...prev, ...requiredRefErrors }));
      }
      setShouldDisplayErrors(true);
      return;
    }

    const params = Object.fromEntries(
      Object.entries(blobUpdates).map(([field, { value }]) => {
        return [field, value];
      }),
    );
    const itemId = item.id || params.id || id();
    delete params.id;
    try {
      let chunks = tx[namespace.name][itemId];
      const unlinks = [];
      const links = [];
      for (const [attrName, v] of Object.entries(refUpdates)) {
        for (const [id, { action }] of Object.entries(v)) {
          if (action === 'link') {
            links.push({ [attrName]: id });
          }
          if (action === 'unlink') {
            unlinks.push({ [attrName]: id });
          }
        }
      }

      // Do unlinks first
      for (const unlink of unlinks) {
        chunks = chunks.unlink(unlink);
      }
      chunks = chunks.update(params);
      for (const link of links) {
        chunks = chunks.link(link);
      }

      await db.transact(chunks);

      onClose();
      successToast('Successfully updated row!');
    } catch (e: any) {
      const message = e.message;
      if (message) {
        errorToast(`Failed to save row: ${message}`);
      } else {
        throw e;
      }
    }
  };

  return (
    <ActionForm className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 px-1">
        <h5 className="flex text-lg font-bold">
          {op == 'edit' ? 'Edit row' : 'Add row'}
        </h5>
        <code className="text-muted-foreground font-mono text-sm font-medium">
          {op == 'edit' ? (
            <>
              {namespace.name}['{item.id}']
            </>
          ) : (
            <>{namespace.name}</>
          )}
        </code>
      </div>
      <div
        ref={formBodyRef}
        className="scrollbar-gutter-stable mt-4 min-h-0 flex-1 overflow-y-auto px-4 pb-4"
      >
        <div className="flex flex-col gap-4">
          {op === 'add' ? (
            <div key="id" className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <Label className="font-mono">
                  <div className="flex gap-1">
                    id{' '}
                    <Button
                      type="link"
                      size="mini"
                      variant="subtle"
                      onClick={() => handleUpdateFieldValue('id', id())}
                    >
                      <RefreshCwIcon />
                    </Button>
                  </div>
                </Label>
              </div>
              <div className="flex flex-col gap-1">
                <Input
                  value={blobUpdates.id?.value ?? ''}
                  onChange={(e) =>
                    handleUpdateFieldValue('id', e.target.value, uuidValidate)
                  }
                />
              </div>{' '}
              {/* SidekickDB: this dialog's errors are in the destructive
                  token, readable on its face in both themes; Tailwind's
                  red-500 was under 4.5:1. */}
              {blobUpdates.id?.error && shouldDisplayErrors && (
                <span className="text-destructive text-sm font-medium">
                  {blobUpdates.id.error}
                </span>
              )}
            </div>
          ) : null}

          {editableBlobAttrs.map((attr, i) => {
            const tabIndex = i + 1;
            const { type, value, error } = blobUpdates[attr.name] || {
              type: 'string',
              value: defaultValueByType['string'],
            };
            const json =
              jsonUpdates[attr.name] ||
              (value !== null ? JSON.stringify(value, null, 2) : 'null');
            const isNullField = nullFields[attr.name];
            const autoFocusField = shouldAutoFocus(attr.name);

            return (
              <div
                key={attr.name}
                ref={setFieldSectionRef(attr.name)}
                className="flex flex-col gap-1"
              >
                <div className="flex items-center justify-between">
                  <Label className="font-mono">{attr.name}</Label>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center">
                      {!attr.isRequired && (
                        <Checkbox
                          checked={isNullField}
                          onChange={(checked) =>
                            handleNullToggle(attr.name, checked)
                          }
                          label={
                            <span className="text-muted-foreground text-[10px] uppercase">
                              null
                            </span>
                          }
                        />
                      )}
                    </div>
                    <Select
                      className="w-24 rounded-sm px-2 py-0.5 text-sm"
                      value={type}
                      options={validFieldTypeOptions(attr.checkedDataType)}
                      onChange={(option) =>
                        handleChangeFieldType(
                          attr.name,
                          option!.value as FieldType,
                        )
                      }
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  {!isNullField ? (
                    <div className="flex space-x-1">
                      <div className="flex-1">
                        {type === 'json' ? (
                          <div className="h-32 w-full rounded-sm border">
                            <CodeEditor
                              darkMode={explorerProps.darkMode}
                              tabIndex={tabIndex}
                              language="json"
                              value={json}
                              onChange={(code) =>
                                handleUpdateJson(attr.name, code)
                              }
                              onMount={(editor) => {
                                if (autoFocusField) {
                                  editor.focus();
                                }
                              }}
                            />
                          </div>
                        ) : type === 'boolean' ? (
                          <Select
                            tabIndex={tabIndex}
                            value={value}
                            options={[
                              { value: 'false', label: 'false' },
                              { value: 'true', label: 'true' },
                            ]}
                            onChange={(option) =>
                              handleUpdateFieldValue(attr.name, option!.value)
                            }
                          />
                        ) : type === 'number' ? (
                          <Input
                            tabIndex={tabIndex}
                            type="number"
                            autoFocus={autoFocusField}
                            value={value ?? ''}
                            onChange={(num) =>
                              handleUpdateFieldValue(
                                attr.name,
                                num.target.value,
                              )
                            }
                          />
                        ) : (
                          <ResizingTextArea
                            tabIndex={tabIndex}
                            autoFocus={autoFocusField}
                            value={value ?? ''}
                            onChange={(e) =>
                              handleUpdateFieldValue(attr.name, e.target.value)
                            }
                            onSave={handleSaveRow}
                          />
                        )}
                      </div>
                      {attr.checkedDataType === 'date' && (
                        <Button
                          variant="subtle"
                          size="mini"
                          onClick={() => {
                            handleUpdateFieldValue(
                              attr.name,
                              type === 'number'
                                ? Date.now()
                                : new Date().toISOString(),
                            );
                          }}
                        >
                          <ClockIcon />
                          now
                        </Button>
                      )}
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      autoFocus={autoFocusField}
                      onClick={() => handleNullToggle(attr.name, false)}
                      className="text-muted-foreground flex-1 justify-start px-3 font-normal italic"
                    >
                      null
                    </Button>
                  )}
                  {error && shouldDisplayErrors && (
                    <span className="text-destructive text-sm font-medium">
                      {error}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {editableRefAttrs.map((attr, i) => {
            const namespace = attr.isForward
              ? attr.linkConfig.reverse!.nsMap
              : attr.linkConfig.forward.nsMap;

            if (!namespace) {
              // Sometimes we get links to namespaces that don't exist
              return null;
            }

            return (
              <div
                key={attr.name}
                ref={setFieldSectionRef(attr.name)}
                className="flex flex-col gap-1"
              >
                <div className="flex items-center justify-between">
                  <Label className="font-mono">{attr.name}</Label>
                  <span className="rounded-sm px-2 py-0.5 text-sm">
                    Link to <code>{namespace.name}</code>
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <RefItem
                    db={db}
                    item={item}
                    namespace={namespace}
                    attr={attr}
                    refUpdates={refUpdates[attr.name]}
                    handleLinkRef={handleLinkRef}
                    handleUnlinkRef={handleUnlinkRef}
                  />
                  {refFieldErrors[attr.name] && shouldDisplayErrors && (
                    <span className="text-destructive text-sm font-medium">
                      {refFieldErrors[attr.name]}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 shrink-0 border-t px-1 pt-4">
        <div className="flex flex-row items-center justify-between gap-1">
          {shouldDisplayErrors && hasFormErrors ? (
            <span className="text-destructive text-sm font-medium">
              Failed to save. Please check above for errors.
            </span>
          ) : (
            <span />
          )}
          <div className="flex flex-row items-center gap-1">
            <Button type="button" variant="secondary" onClick={handleResetForm}>
              Reset
            </Button>
            <ActionButton
              tabIndex={editableBlobAttrs.length + 1}
              type="submit"
              variant="primary"
              label="Save"
              submitLabel="Saving..."
              errorMessage="Failed to save row."
              onClick={handleSaveRow}
            />
          </div>
        </div>
      </div>
    </ActionForm>
  );
}
