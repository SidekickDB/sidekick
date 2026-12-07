// SidekickDB: an Explorer-like panel for the harness (harness.tsx): a
// namespace list, a toolbar of popups, a table, the old ui.tsx controls and
// the code editor in a dialog. No backend; the actions only write to a log.
import { useState } from 'react';
import { Button } from '../src/components/shadcn/ui/button';
import { Checkbox } from '../src/components/shadcn/ui/checkbox';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../src/components/shadcn/ui/combobox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../src/components/shadcn/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../src/components/shadcn/ui/dropdown-menu';
import { Input } from '../src/components/shadcn/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '../src/components/shadcn/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../src/components/shadcn/ui/select';
import { Switch } from '../src/components/shadcn/ui/switch';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../src/components/shadcn/ui/tooltip';
import * as old from '../src/components/ui';

const namespaces = ['$users', 'goals', 'todos', 'tags'];
const attrs = ['id', 'title', 'createdAt', 'done', 'owner'];
const sizes = [
  { label: '25 rows', value: '25' },
  { label: '50 rows', value: '50' },
  { label: '100 rows', value: '100' },
];

export function HarnessPanel({ darkMode }: { darkMode: boolean }) {
  const [log, setLog] = useState<string[]>([]);
  const add = (entry: string) => setLog((l) => [...l, entry]);
  const [namespace, setNamespace] = useState('goals');
  const [size, setSize] = useState<string | null>('50');
  const [filter, setFilter] = useState<string | null>(null);
  const [oldSize, setOldSize] = useState('25');
  const [oldText, setOldText] = useState('');
  const [oldChecked, setOldChecked] = useState(false);
  const [oldView, setOldView] = useState('table');
  const [oldDialog, setOldDialog] = useState(false);
  const [code, setCode] = useState('{\n  "goals": {}\n}');

  return (
    <div
      data-testid="panel"
      // No colours of its own: the page background and text colour come
      // from the document's body, or StyleMe's container in shadow DOM.
      className="flex h-full text-sm"
    >
      <aside className="glass-panel m-2 flex w-40 flex-col gap-1 rounded-lg p-2">
        {namespaces.map((n) => (
          <button
            key={n}
            onClick={() => setNamespace(n)}
            className={
              'rounded-md px-2 py-1 text-left ' +
              (n === namespace
                ? 'bg-accent text-accent-foreground'
                : 'hover:bg-muted')
            }
          >
            {n}
          </button>
        ))}
      </aside>
      <main className="m-2 flex min-w-0 flex-1 flex-col gap-2 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Combobox
            items={attrs}
            value={filter}
            onValueChange={(v) => {
              setFilter(v as string);
              add('filter:' + v);
            }}
          >
            <ComboboxInput
              data-testid="combo-input"
              placeholder="Filter..."
              className="w-48"
            />
            <ComboboxContent data-testid="combo-popup">
              <ComboboxEmpty>No attribute</ComboboxEmpty>
              <ComboboxList>
                {(item: string) => (
                  <ComboboxItem key={item} value={item}>
                    {item}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <Select
            items={sizes}
            value={size}
            onValueChange={(v) => {
              setSize(v as string);
              add('size:' + v);
            }}
          >
            <SelectTrigger data-testid="select-trigger" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent data-testid="select-popup">
              {sizes.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="outline" data-testid="menu-trigger" />}
            >
              Export
            </DropdownMenuTrigger>
            <DropdownMenuContent data-testid="menu-popup">
              <DropdownMenuItem onClick={() => add('menu:csv')}>
                Copy as CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => add('menu:md')}>
                Copy as Markdown
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => add('menu:delete')}
              >
                Delete rows
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Fill width"
                  data-testid="tip-trigger"
                />
              }
            >
              ⇥
            </TooltipTrigger>
            <TooltipContent data-testid="tip-popup">Fill width</TooltipContent>
          </Tooltip>
          <Popover>
            <PopoverTrigger
              render={
                <Button variant="outline" data-testid="popover-trigger" />
              }
            >
              Info
            </PopoverTrigger>
            <PopoverContent data-testid="popover-popup">
              <PopoverHeader>
                <PopoverTitle>{namespace}</PopoverTitle>
                <PopoverDescription>
                  30 rows, {attrs.length} attributes.
                </PopoverDescription>
              </PopoverHeader>
            </PopoverContent>
          </Popover>
          <Dialog>
            <DialogTrigger render={<Button data-testid="dialog-trigger" />}>
              Add row
            </DialogTrigger>
            <DialogContent data-testid="dialog-popup">
              <DialogHeader>
                <DialogTitle>Add row to {namespace}</DialogTitle>
              </DialogHeader>
              <label className="flex flex-col gap-1">
                title
                <Input data-testid="dialog-input" defaultValue="" />
              </label>
              <label className="flex items-center gap-2">
                <Checkbox data-testid="dialog-check" /> done
              </label>
              <label className="flex items-center gap-2">
                <Switch data-testid="dialog-switch" /> pretty
              </label>
              <Select items={sizes} defaultValue="25">
                <SelectTrigger
                  data-testid="dialog-select-trigger"
                  className="w-32"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent data-testid="dialog-select-popup">
                  {sizes.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>
                  Cancel
                </DialogClose>
                <Button onClick={() => add('save')}>Save</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Dialog>
            <DialogTrigger
              render={<Button variant="outline" data-testid="editor-trigger" />}
            >
              Edit JSON
            </DialogTrigger>
            <DialogContent data-testid="editor-popup" className="sm:max-w-xl">
              <DialogHeader>
                <DialogTitle>Edit JSON</DialogTitle>
              </DialogHeader>
              <div className="h-48">
                <old.CodeEditor
                  language="json"
                  darkMode={darkMode}
                  value={code}
                  onChange={setCode}
                />
              </div>
            </DialogContent>
          </Dialog>
        </div>
        <div
          data-testid="old-controls"
          className="flex flex-wrap items-center gap-2"
        >
          <old.Button
            variant="secondary"
            onClick={() => setOldDialog(true)}
            title="old-dialog-trigger"
          >
            Old dialog
          </old.Button>
          <old.Select
            value={oldSize}
            options={sizes}
            onChange={(o) => o && setOldSize(o.value)}
            title="old-select"
          />
          <old.DropdownMenu>
            <old.DropdownMenuTrigger asChild>
              <button data-testid="old-menu-trigger" className="border px-2">
                Old menu
              </button>
            </old.DropdownMenuTrigger>
            <old.DropdownMenuContent data-testid="old-menu-popup">
              <old.DropdownMenuItem onSelect={() => add('old-menu')}>
                Old item
              </old.DropdownMenuItem>
            </old.DropdownMenuContent>
          </old.DropdownMenu>
          <old.TextInput
            value={oldText}
            onChange={setOldText}
            placeholder="Old input"
          />
          <old.Checkbox
            checked={oldChecked}
            onChange={setOldChecked}
            label="Old checkbox"
          />
          <old.ToggleGroup
            items={[
              { id: 'table', label: 'Table' },
              { id: 'json', label: 'JSON' },
            ]}
            selectedId={oldView}
            onChange={(item) => setOldView(item.id)}
          />
          <old.Dialog
            open={oldDialog}
            title="Old dialog"
            onClose={() => setOldDialog(false)}
          >
            <old.SectionHeading>Old dialog</old.SectionHeading>
            <old.Button onClick={() => setOldDialog(false)}>Close</old.Button>
          </old.Dialog>
        </div>
        <div
          className="bg-card relative flex-1 overflow-auto rounded-lg"
          data-testid="table"
        >
          <div className="border-border bg-muted text-muted-foreground sticky top-0 z-10 flex border-b font-mono text-xs shadow-sm">
            {attrs.map((a) => (
              <div
                key={a}
                className="border-border w-32 shrink-0 border-r px-2 py-1"
              >
                {a}
              </div>
            ))}
          </div>
          {Array.from({ length: 30 }, (_, i) => (
            <div
              key={i}
              className="border-border hover:bg-muted/60 flex border-b font-mono text-xs"
            >
              {attrs.map((a) => (
                <div
                  key={a}
                  className="border-border w-32 shrink-0 truncate border-r px-2 py-1"
                >
                  {a}-{i}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p data-testid="plain-text">Plain text, with no colour of its own.</p>
        <pre data-testid="log" className="text-muted-foreground text-xs">
          {log.join(' ')}
        </pre>
      </main>
    </div>
  );
}
