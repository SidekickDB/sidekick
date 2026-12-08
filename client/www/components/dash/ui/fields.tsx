'use client';

import * as React from 'react';
import { cn } from 'cn';
import { Input } from '@/components/shadcn/ui/input';
import { Textarea } from '@/components/shadcn/ui/textarea';
import { Checkbox as StockCheckbox } from '@/components/shadcn/ui/checkbox';
import {
  Select as StockSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/shadcn/ui/select';

export function Label({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="field-label"
      className={cn('text-sm font-medium', className)}
      {...props}
    />
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return <span className="text-destructive text-sm">{children}</span>;
}

export function TextInput({
  value,
  type,
  onChange,
  label,
  error,
  className,
  ignorePasswordManager,
  ...props
}: Omit<React.ComponentProps<'input'>, 'type' | 'onChange' | 'value'> & {
  value: string;
  type?: 'text' | 'email' | 'sensitive' | 'password';
  onChange: (value: string) => void;
  label?: React.ReactNode;
  error?: React.ReactNode;
  // Suppress the password manager overlay on non-credential fields
  // (e.g. naming a namespace or app), where their icon is just noise.
  ignorePasswordManager?: boolean;
}) {
  const sensitive = type === 'sensitive';
  // Sensitive inputs already opt out of password managers so they can't
  // save the secret; plain fields can opt out to drop the noisy icon.
  const ignorePw = sensitive || ignorePasswordManager;

  return (
    <label className="flex flex-col gap-1.5">
      {label ? <Label>{label}</Label> : null}
      {/* The caller's props come first, so they cannot undo the
          protections below. */}
      <Input
        {...props}
        // Try to prevent password managers (LastPass, 1Password,
        // BitWarden) from attaching to or saving the input.
        {...(ignorePw && {
          autoComplete: 'off',
          'data-lpignore': 'true',
          'data-1p-ignore': 'true',
          'data-bwignore': 'true',
          'data-form-type': 'other',
        })}
        // LastPass attaches its UI to any <input type="password"> even when
        // data-lpignore="true" is set, so a sensitive field is type="text"
        // masked with -webkit-text-security.
        type={sensitive ? 'text' : (type ?? 'text')}
        // type="text" spellchecks, autocorrects and autocapitalizes, any of
        // which can change a secret or train the keyboard on it.
        {...(sensitive && {
          style: {
            ...props.style,
            WebkitTextSecurity: 'disc',
          } as React.CSSProperties,
          spellCheck: false,
          autoCapitalize: 'none',
          autoCorrect: 'off',
        })}
        {...(error && { 'aria-invalid': true })}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={className}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </label>
  );
}

export function TextArea({
  value,
  onChange,
  label,
  error,
  className,
  ...props
}: Omit<React.ComponentProps<'textarea'>, 'onChange' | 'value'> & {
  value: string;
  onChange: (value: string) => void;
  label?: React.ReactNode;
  error?: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      {label ? <Label>{label}</Label> : null}
      <Textarea
        {...props}
        {...(error && { 'aria-invalid': true })}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={className}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </label>
  );
}

export function Checkbox({
  label,
  error,
  checked,
  onChange,
  className,
  labelClassName,
  disabled,
  required,
  title,
  ...props
}: Omit<
  React.ComponentProps<typeof StockCheckbox>,
  | 'checked'
  | 'onChange'
  | 'onCheckedChange'
  | 'title'
  | 'render'
  | 'nativeButton'
> & {
  label?: React.ReactNode;
  error?: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean, event: Event) => void;
  className?: string;
  labelClassName?: string;
  disabled?: boolean;
  required?: boolean;
  title?: string;
}) {
  return (
    <label
      title={title}
      className={cn(
        'flex cursor-pointer items-start gap-2',
        disabled && 'cursor-default opacity-60',
        labelClassName,
      )}
    >
      <StockCheckbox
        {...props}
        {...(error && { 'aria-invalid': true })}
        className={cn('mt-1', className)}
        checked={checked}
        disabled={disabled}
        required={required}
        onCheckedChange={(c, details) => onChange(c, details.event)}
      />
      <span className="flex flex-col gap-1">
        {label}
        {error ? <FieldError>{error}</FieldError> : null}
      </span>
    </label>
  );
}

type Option<Value> = { label: React.ReactNode; value: Value };

export function Select<Value extends string | boolean>({
  value,
  options,
  className,
  onChange,
  disabled,
  emptyLabel,
  noOptionsLabel,
  contentClassName,
  visibleValue,
  title,
  tabIndex,
  ...props
}: Omit<
  React.ComponentProps<typeof SelectTrigger>,
  'value' | 'onChange' | 'children' | 'title' | 'render' | 'nativeButton'
> & {
  value?: Value;
  options: Option<Value>[];
  className?: string;
  onChange: (option?: Option<Value>) => void;
  disabled?: boolean;
  emptyLabel?: React.ReactNode;
  noOptionsLabel?: React.ReactNode;
  contentClassName?: string;
  visibleValue?: React.ReactNode;
  title?: string;
  tabIndex?: number;
}) {
  // As before, no value and an empty string both show emptyLabel.
  const selected = value === undefined || value === '' ? null : value;

  return (
    <StockSelect
      items={options}
      value={selected}
      disabled={disabled}
      onValueChange={(v) => onChange(options.find((o) => o.value === v))}
    >
      <SelectTrigger
        {...props}
        className={className}
        title={title}
        tabIndex={tabIndex}
      >
        <SelectValue placeholder={emptyLabel}>
          {selected === null ? undefined : visibleValue}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        {options.map((o) => (
          <SelectItem key={String(o.value)} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
        {options.length === 0 && noOptionsLabel}
      </SelectContent>
    </StockSelect>
  );
}
