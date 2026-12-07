// SidekickDB: the dashboard control wrappers in components/dash/ui, rendered
// on the server.
import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Badge, Checkbox, Select, TextInput } from '@/components/dash/ui';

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
