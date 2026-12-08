// SidekickDB: the dashboard control wrappers in components/dash/ui, rendered
// on the server.
import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Badge,
  Button,
  Checkbox,
  IconButton,
  Select,
  TextInput,
  ToggleGroup,
} from '@/components/dash/ui';
import { returnFocusTarget } from '@/components/dash/ui/overlays';
import { keepFocusInOpenDialog } from '@/components/dash/ui/legacy';

test('a Select with boolean values shows the chosen label', () => {
  const options = [
    { label: 'Enabled', value: true },
    { label: 'Disabled', value: false },
  ];
  const html = (value?: boolean) =>
    renderToStaticMarkup(
      <Select
        value={value}
        options={options}
        onChange={() => {}}
        emptyLabel="Pick one"
        id="flag"
      />,
    );
  expect(html(false)).toContain('>Disabled<');
  expect(html(true)).toContain('>Enabled<');
  expect(html(undefined)).toContain('Pick one');
  // Unknown props land on the trigger.
  expect(html(true)).toMatch(
    /<button[^>]*id="flag"[^>]*data-slot="select-trigger"/,
  );
});

test('a badge with its own background is not the ink default', () => {
  const html = (className?: string) =>
    renderToStaticMarkup(<Badge className={className}>x</Badge>);
  expect(html()).toContain('data-variant="default"');
  expect(html('bg-amber-100 text-amber-800')).toContain(
    'data-variant="secondary"',
  );
  expect(html('dark:bg-red-500/20 text-red-800')).toContain(
    'data-variant="secondary"',
  );
  expect(html('text-sm')).toContain('data-variant="default"');
});

test('Checkbox passes unknown props to the checkbox', () => {
  const html = renderToStaticMarkup(
    <Checkbox checked onChange={() => {}} label="Ok" aria-describedby="hint" />,
  );
  expect(html).toMatch(
    /<span(?=[^>]*aria-describedby="hint")(?=[^>]*data-slot="checkbox")/,
  );
  expect(html).toContain('data-checked');
});

test("a caller's props cannot weaken a sensitive input", () => {
  const html = renderToStaticMarkup(
    <TextInput
      type="sensitive"
      value="secret"
      onChange={() => {}}
      style={{ color: 'red' }}
      autoComplete="current-password"
      spellCheck
    />,
  );
  expect(html).toContain('type="text"');
  expect(html).toMatch(/style="[^"]*color:red[^"]*-webkit-text-security:disc/);
  expect(html).toContain('autoComplete="off"');
  expect(html).not.toContain('current-password');
  expect(html).toContain('spellCheck="false"');
  expect(html).toContain('autoCapitalize="none"');
  expect(html).toContain('autoCorrect="off"');
  expect(html).toContain('data-lpignore="true"');
});

test('a plain input keeps the attributes its caller passes', () => {
  const html = renderToStaticMarkup(
    <TextInput
      type="email"
      value=""
      onChange={() => {}}
      style={{ color: 'red' }}
      autoComplete="email"
    />,
  );
  expect(html).toContain('autoComplete="email"');
  expect(html).toContain('style="color:red"');
  expect(html).not.toContain('data-lpignore');
});

test('a loading button is busy and disabled', () => {
  const html = renderToStaticMarkup(
    <Button loading aria-busy={false}>
      Save
    </Button>,
  );
  expect(html).toMatch(/<button(?=[^>]*aria-busy="true")(?=[^>]*disabled)/);
});

test('a button rendering a link has no type, a native one keeps it', () => {
  const link = renderToStaticMarkup(
    <Button nativeButton={false} role={undefined} render={<a href="/x" />}>
      Go
    </Button>,
  );
  expect(link).toMatch(/^<a [^>]*href="\/x"/);
  expect(link).not.toContain('type=');
  expect(link).not.toContain('role=');
  expect(renderToStaticMarkup(<Button>Save</Button>)).toMatch(
    /<button[^>]*type="button"/,
  );
  expect(renderToStaticMarkup(<Button type="submit">Save</Button>)).toMatch(
    /<button[^>]*type="submit"/,
  );
});

test('an icon button keeps its label', () => {
  const html = renderToStaticMarkup(
    <IconButton
      icon={null}
      label="Save As..."
      aria-label="Something else"
      onClick={() => {}}
    />,
  );
  expect(html).toContain('aria-label="Save As..."');
  expect(html).not.toContain('Something else');
});

test('the toggle group presses the selected item', () => {
  const html = renderToStaticMarkup(
    <ToggleGroup
      items={[
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ]}
      selectedId="b"
      onChange={() => {}}
      ariaLabel="Pick"
    />,
  );
  expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="A"/);
  expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="B"/);
});

// An open dialog renders nothing on the server (Base UI mounts its popup in
// the browser), so the dialog's focus is checked in a browser. These are the
// two pieces that decide it, on stand-in elements.
function element(attributes: Record<string, string>, parent?: any): any {
  const el: any = {
    parent,
    getAttribute: (name: string) => attributes[name] ?? null,
    closest(selector: string) {
      const role = /^\[role="(\w+)"\]$/.exec(selector)?.[1];
      for (let e = el; e; e = e.parent) {
        if (e.getAttribute('role') === role) return e;
      }
      return null;
    },
  };
  return el;
}

test('a dialog opened from a menu item gives focus back to the menu trigger', () => {
  const trigger = element({ id: 'trigger' });
  const ownerDocument = {
    getElementById: (id: string) => (id === 'trigger' ? trigger : null),
  };
  const menu = element({ role: 'menu', 'aria-labelledby': 'trigger' });
  const item = element({ role: 'menuitem' }, menu);
  item.ownerDocument = ownerDocument;
  const button = element({}, item);
  button.ownerDocument = ownerDocument;
  expect(returnFocusTarget(item)).toBe(trigger);
  expect(returnFocusTarget(button)).toBe(trigger);

  const plain = element({});
  plain.ownerDocument = ownerDocument;
  expect(returnFocusTarget(plain)).toBe(plain);
  expect(returnFocusTarget(null)).toBeNull();

  // Nothing focused at opening: no target, so the dialog keeps its default.
  const body = element({});
  const html = element({});
  body.ownerDocument = html.ownerDocument = {
    ...ownerDocument,
    body,
    documentElement: html,
  };
  expect(returnFocusTarget(body)).toBeNull();
  expect(returnFocusTarget(html)).toBeNull();
});

test('a closing legacy menu leaves focus alone while a dialog is open', () => {
  const original = globalThis.document;
  const prevented = (dialogOpen: boolean) => {
    (globalThis as any).document = {
      querySelector: (s: string) =>
        dialogOpen && s === '[data-slot="dialog-content"]' ? {} : null,
    };
    let called = false;
    keepFocusInOpenDialog({
      preventDefault: () => (called = true),
    } as unknown as Event);
    return called;
  };
  try {
    expect(prevented(true)).toBe(true);
    expect(prevented(false)).toBe(false);
  } finally {
    (globalThis as any).document = original;
  }
});
