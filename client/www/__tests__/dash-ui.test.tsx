// SidekickDB: the dashboard control wrappers in components/dash/ui, rendered
// on the server.
import { expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Badge, Checkbox, Select } from '@/components/dash/ui';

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
