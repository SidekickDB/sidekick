// SidekickDB: the Explorer's link search and row tooltip, the real
// components from edit-row-dialog.tsx, on a stand-in database with a few
// rows, so their popups can be checked without a backend:
// /harness.html?parts=explorer&dom=shadow&theme=dark with `pnpm dev:demo`.
import { useState } from 'react';
import {
  LinkCombobox,
  RefItemTooltip,
} from '../src/components/explorer/edit-row-dialog';
import { Button, Dialog } from '../src/components/explorer/controls';
import type { SchemaAttr, SchemaNamespaceMap } from '../src/types';

const title: SchemaAttr = {
  id: 'attr-title',
  isForward: true,
  namespace: 'goals',
  name: 'title',
  type: 'blob',
  isIndex: true,
  isUniq: false,
  cardinality: 'one',
  checkedDataType: 'string',
  sortable: true,
  linkConfig: {
    forward: { id: '', namespace: '', attr: '', nsMap: null as any },
    reverse: undefined,
  },
};

const goals: SchemaNamespaceMap = {
  id: 'ns-goals',
  name: 'goals',
  attrs: { title },
};

const rows = [
  { id: '0b7c2f3e-1d55-4c1a-9d1b-6c1f0a3e9a01', title: 'Ship the release' },
  { id: '3f9a1e22-7b40-4e8b-a2c6-0d4e5f6a7b02', title: 'Write the docs' },
  { id: '8d2e6a10-5c3f-4b7e-9a1d-2e3f4a5b6c03', title: 'Fix the login' },
];

// Only what the two components call: useQuery.
const db = {
  useQuery: (q: any) =>
    q ? { data: { goals: rows }, isLoading: false } : { isLoading: false },
} as any;

export function ExplorerParts({ darkMode }: { darkMode: boolean }) {
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  return (
    <div data-testid="parts" className="flex flex-col gap-4 p-4 text-sm">
      <p data-testid="plain-text">
        Plain text, with no colour of its own ({darkMode ? 'dark' : 'light'}).
      </p>
      <div className="flex items-center gap-2">
        <code>{rows[0].id}</code>
        <RefItemTooltip db={db} namespace={goals} item={rows[0]} />
      </div>
      <Button
        variant="secondary"
        data-testid="link-dialog-trigger"
        onClick={() => setOpen(true)}
      >
        Add link
      </Button>
      <Dialog open={open} title="Add link" onClose={() => setOpen(false)}>
        <div className="h-64">
          <LinkCombobox
            db={db}
            namespace={goals}
            ignoreIds={new Set()}
            onLinkRef={(item) => setLog((l) => [...l, 'link:' + item.id])}
            onClose={() => setLog((l) => [...l, 'close'])}
          />
        </div>
      </Dialog>
      <pre data-testid="log" className="text-muted-foreground text-xs">
        {log.join(' ')}
      </pre>
    </div>
  );
}
