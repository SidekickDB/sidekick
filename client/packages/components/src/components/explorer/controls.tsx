'use client';

// SidekickDB: the Explorer's controls. Explorer files import controls from
// here instead of '../ui', so the Explorer moves to the Base UI shadcn/ui
// components (../shadcn/ui) while the old controls in '../ui' stay exported,
// unchanged, for the pages that still use them. The wrappers keep the old
// props, as the dashboard's (client/www/components/dash/ui) do. The custom
// parts (Content, Divider, Fence, CodeEditor) are drawn in Solid Glass's
// tokens, so they follow the theme in the document and in the shadow root.

import * as React from 'react';
import { Editor, type OnMount } from '@monaco-editor/react';
import { InfoIcon } from 'lucide-react';
import Highlight, { defaultProps, type PrismTheme } from 'prism-react-renderer';
import { cn } from '../ui';
import { errorToast, successToast } from '../toast';
import { Button as StockButton, buttonVariants } from '../shadcn/ui/button';
import { Checkbox as StockCheckbox } from '../shadcn/ui/checkbox';
import {
  Dialog as StockDialog,
  DialogContent,
  DialogTitle,
} from '../shadcn/ui/dialog';
import { Input } from '../shadcn/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../shadcn/ui/popover';
import {
  Select as StockSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../shadcn/ui/select';
import {
  ToggleGroup as StockToggleGroup,
  ToggleGroupItem,
} from '../shadcn/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '../shadcn/ui/tooltip';

export { Input } from '../shadcn/ui/input';
export {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '../shadcn/ui/input-group';
export { Textarea } from '../shadcn/ui/textarea';
export { Switch } from '../shadcn/ui/switch';
export { Tooltip, TooltipContent, TooltipTrigger } from '../shadcn/ui/tooltip';
export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../shadcn/ui/dropdown-menu';
export {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../shadcn/ui/combobox';

// Buttons. Primary (and cta) is the stock default variant, Solid Glass's ink
// pane. No data-variant attribute: Solid Glass keys unlayered rules on it,
// which would beat a caller's classes.

const variants = {
  primary: 'default',
  cta: 'default',
  secondary: 'outline',
  subtle: 'ghost',
  destructive: 'destructive',
} as const;

const sizes = {
  nano: 'xs',
  mini: 'sm',
  normal: 'default',
  large: 'lg',
  xl: 'lg',
  icon: 'icon',
  'icon-sm': 'icon-sm',
  'icon-xs': 'icon-xs',
} as const;

type ButtonProps = Omit<
  React.ComponentProps<typeof StockButton>,
  'type' | 'variant' | 'size'
> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  type?: 'link' | 'link-new' | 'button' | 'submit';
  href?: string;
  loading?: boolean;
};

export function Button({
  variant = 'primary',
  size = 'normal',
  type = 'button',
  href,
  loading,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const inactive = loading || disabled;

  if (type === 'link' || (type === 'link-new' && href)) {
    // A plain <a>: Base UI's Button with nativeButton={false} would add
    // role="button" to a link.
    const { onClick, ...rest } = props as React.ComponentProps<'a'>;
    return (
      <a
        data-slot="button"
        className={cn(
          buttonVariants({ variant: variants[variant], size: sizes[size] }),
          inactive && 'pointer-events-none opacity-50',
          loading && 'cursor-wait',
          className,
        )}
        {...(type === 'link-new'
          ? { target: '_blank', rel: 'noopener noreferrer' }
          : {})}
        {...(inactive ? { 'aria-disabled': true } : { href, onClick })}
        {...rest}
      >
        {children}
      </a>
    );
  }

  return (
    <StockButton
      type={type === 'submit' ? 'submit' : 'button'}
      variant={variants[variant]}
      size={sizes[size]}
      disabled={inactive}
      aria-busy={loading || undefined}
      className={cn(loading && 'cursor-wait', className)}
      {...props}
    >
      {children}
    </StockButton>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  labelDirection,
  variant,
  className,
  ...props
}: Omit<
  React.ComponentProps<typeof StockButton>,
  'variant' | 'size' | 'onClick' | 'children'
> & {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  labelDirection?: 'top' | 'bottom' | 'left' | 'right';
  variant?: 'primary' | 'secondary' | 'subtle';
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <StockButton
            variant={variants[variant ?? 'subtle']}
            size="icon"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={className}
            {...props}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent side={labelDirection}>{label}</TooltipContent>
    </Tooltip>
  );
}

function errorMessageFrom(errorMessage: string, error: any): string {
  let base = errorMessage;

  const topLevelMessage = error?.message as string | undefined;
  const hintMessage = error?.hint?.errors?.[0]?.message as string | undefined;

  const hasTopLevelMessage = topLevelMessage?.length;
  if (hasTopLevelMessage) {
    base += `\n${topLevelMessage}`;
  }

  // Sometimes the hint is already part of the top-level message.
  const hintIsDistinct =
    hintMessage?.length &&
    (!hasTopLevelMessage || topLevelMessage!.indexOf(hintMessage) === -1);

  if (hintIsDistinct) {
    base += `\n${hintMessage}`;
  }

  return base;
}

export function ActionButton({
  type,
  variant,
  disabled,
  className,
  label,
  submitLabel,
  errorMessage,
  successMessage,
  onClick,
  tabIndex,
  title,
  ...props
}: Omit<
  React.ComponentProps<typeof Button>,
  'type' | 'variant' | 'onClick' | 'children' | 'loading'
> & {
  type?: 'button' | 'submit';
  variant?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  className?: string;
  label: React.ReactNode;
  submitLabel: string;
  errorMessage: string;
  successMessage?: string;
  onClick: () => any;
  tabIndex?: number;
  title?: string;
}) {
  const [submitting, setSubmitting] = React.useState(false);

  async function _onClick() {
    if (submitting) return;

    setSubmitting(true);
    try {
      await onClick();
      if (successMessage) {
        successToast(successMessage);
      }
    } catch (error) {
      errorToast(errorMessageFrom(errorMessage, error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Button
      tabIndex={tabIndex}
      variant={variant ?? 'secondary'}
      type={type}
      disabled={disabled || submitting}
      className={className}
      onClick={_onClick}
      title={title}
      {...props}
    >
      {submitting ? submitLabel : label}
    </Button>
  );
}

// A button that fills from the left while a job runs.
export function ProgressButton({
  percentage = 0,
  loading,
  className,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { percentage?: number }) {
  return (
    <Button
      loading={loading}
      className={cn('relative overflow-hidden', className)}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="bg-foreground/15 absolute inset-0 origin-left transition-transform duration-300 ease-in-out"
          style={{
            transform: `scaleX(${Math.max(0, Math.min(100, percentage)) / 100})`,
          }}
        />
      )}
      <span className="relative z-10">{children}</span>
    </Button>
  );
}

// The namespace list: one button per item, the selected one pressed and
// filled with the accent.
export function ToggleCollection({
  className,
  buttonClassName,
  items,
  onChange,
  selectedId,
  disabled,
}: {
  className?: string;
  buttonClassName?: string;
  items: { id: string; label: React.ReactNode }[];
  selectedId?: string;
  disabled?: boolean;
  onChange: (item: { id: string; label: React.ReactNode }) => void;
}) {
  return (
    <ul className={cn('flex w-full flex-col gap-0.5', className)}>
      {items.map((item) => (
        <li key={item.id}>
          <StockButton
            variant="ghost"
            disabled={disabled}
            aria-pressed={selectedId === item.id}
            onClick={() => onChange(item)}
            className={cn(
              'block h-auto w-full truncate px-3 py-1 text-left font-normal',
              selectedId === item.id &&
                'bg-accent text-accent-foreground font-medium',
              buttonClassName,
            )}
          >
            {item.label}
          </StockButton>
        </li>
      ))}
    </ul>
  );
}

export function ToggleGroup({
  items,
  onChange,
  selectedId,
  ariaLabel,
}: {
  items: { id: string; label: string }[];
  selectedId?: string;
  ariaLabel?: string;
  onChange: (item: { id: string; label: string }) => void;
}) {
  return (
    <StockToggleGroup
      aria-label={ariaLabel}
      variant="outline"
      size="sm"
      spacing={0}
      value={selectedId ? [selectedId] : []}
      onValueChange={(ids) => {
        // Pressing the selected item again empties the value: keep it.
        const item = items.find((i) => i.id === ids[0]);
        if (item) onChange(item);
      }}
    >
      {items.map((item) => (
        <ToggleGroupItem key={item.id} value={item.id} aria-label={item.label}>
          {item.label}
        </ToggleGroupItem>
      ))}
    </StockToggleGroup>
  );
}

// Fields.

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
  style,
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
      <Input
        aria-invalid={error ? true : undefined}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className={className}
        {...props}
        // The protections below come after the caller's props, so none of
        // them can be undone by accident.
        // Try to prevent password managers (LastPass, 1Password,
        // BitWarden) from attaching to or saving the input.
        autoComplete={ignorePw ? 'off' : props.autoComplete}
        data-lpignore={ignorePw ? 'true' : undefined}
        data-1p-ignore={ignorePw ? 'true' : undefined}
        data-bwignore={ignorePw ? 'true' : undefined}
        data-form-type={ignorePw ? 'other' : undefined}
        // LastPass attaches its UI to any <input type="password"> even when
        // data-lpignore="true" is set, so a sensitive field is type="text"
        // masked with -webkit-text-security.
        type={sensitive ? 'text' : (type ?? 'text')}
        style={
          sensitive
            ? ({ ...style, WebkitTextSecurity: 'disc' } as React.CSSProperties)
            : style
        }
        // type="text" spellchecks, autocorrects and autocapitalizes, any of
        // which can change a secret or train the keyboard on it.
        spellCheck={sensitive ? false : props.spellCheck}
        autoCapitalize={sensitive ? 'none' : props.autoCapitalize}
        autoCorrect={sensitive ? 'off' : props.autoCorrect}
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
  'checked' | 'onChange' | 'onCheckedChange' | 'title'
> & {
  label?: React.ReactNode;
  error?: React.ReactNode;
  checked: boolean;
  // The event is the native one (a click or a key press), not React's.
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
        className={cn('mt-0.5', className)}
        checked={checked}
        disabled={disabled}
        required={required}
        aria-invalid={error ? true : undefined}
        onCheckedChange={(c, details) => onChange(c, details.event)}
        {...props}
      />
      {label || error ? (
        <span className="flex flex-col gap-1">
          {label}
          {error ? <FieldError>{error}</FieldError> : null}
        </span>
      ) : null}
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
  'value' | 'onChange' | 'children' | 'title'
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
        className={className}
        title={title}
        tabIndex={tabIndex}
        {...props}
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

// Overlays.

export function useDialog() {
  const [open, setOpen] = React.useState(false);

  return {
    open,
    onOpen() {
      setOpen(true);
    },
    toggleOpen() {
      setOpen((_open) => !_open);
    },
    onClose() {
      setOpen(false);
    },
  };
}

// The old dialog props. The title is read by screen readers only, as before.
export function Dialog({
  open,
  onClose,
  title,
  className,
  children,
  hideCloseButton = false,
  stopFocusPropagation = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  className?: string;
  children: React.ReactNode;
  hideCloseButton?: boolean;
  stopFocusPropagation?: boolean;
  // The rest of useDialog() arrives with {...dialog}.
  onOpen?: () => void;
  toggleOpen?: () => void;
}) {
  return (
    <StockDialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!hideCloseButton}
        onFocusCapture={
          stopFocusPropagation ? (e) => e.stopPropagation() : undefined
        }
        className={cn(
          'max-h-[calc(100%-2rem)] overflow-y-auto sm:max-w-xl',
          className,
        )}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {children}
      </DialogContent>
    </StockDialog>
  );
}

export function InfoTip({ children }: { children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="More information"
        className="inline-flex cursor-pointer align-middle"
      >
        <InfoIcon className="size-[1em]" />
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="w-auto max-w-sm">
        {children}
      </PopoverContent>
    </Popover>
  );
}

// Content.

export function Content({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'text-muted-foreground [&_strong]:text-foreground [&_strong]:font-semibold',
        className,
      )}
      {...props}
    />
  );
}

export function Divider({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  const line = (
    <div
      aria-hidden="true"
      className="bg-border h-px w-full"
      data-orientation="horizontal"
      role="separator"
    />
  );
  return (
    <div className={cn('flex items-center justify-center', className)}>
      {line}
      {children}
      {line}
    </div>
  );
}

// Code. The highlighting takes Solid Glass's syntax colours, on whatever
// the code sits on.

const fenceTheme: PrismTheme = {
  plain: { backgroundColor: 'transparent', color: 'inherit' },
  styles: [
    {
      types: ['comment', 'prolog', 'cdata', 'punctuation', 'operator'],
      style: { color: 'var(--muted-foreground)' },
    },
    { types: ['property', 'attr-name'], style: { color: 'var(--syn-name)' } },
    { types: ['string', 'char'], style: { color: 'var(--syn-string)' } },
    { types: ['number'], style: { color: 'var(--syn-number)' } },
    {
      types: ['boolean', 'null', 'keyword'],
      style: { color: 'var(--syn-keyword)' },
    },
  ],
};

export function Fence({
  code,
  language,
  className,
}: {
  code: string;
  language: 'json';
  className?: string;
}) {
  return (
    <Highlight
      {...defaultProps}
      code={code.trimEnd()}
      language={language}
      theme={fenceTheme}
    >
      {({ className: prismClassName, style, tokens, getTokenProps }) => (
        <pre
          className={cn(prismClassName, 'm-0 font-mono', className)}
          style={style}
        >
          <code>
            {tokens.map((line, lineIndex) => (
              <React.Fragment key={lineIndex}>
                {line
                  .filter((token) => !token.empty)
                  .map((token, tokenIndex) => {
                    const { key, ...props } = getTokenProps({ token });
                    return <span key={key || tokenIndex} {...props} />;
                  })}
                {'\n'}
              </React.Fragment>
            ))}
          </code>
        </pre>
      )}
    </Highlight>
  );
}

export function CodeEditor(props: {
  value: string;
  darkMode: boolean;
  language: string;
  onChange: (value: string) => void;
  onMount?: OnMount;
  path?: string;
  tabIndex?: number;
  readOnly?: boolean;
  className?: string;
}) {
  return (
    <Editor
      theme={props.darkMode ? 'vs-dark' : 'vs-light'}
      className={props.className}
      height="100%"
      language={props.language}
      value={props.value ?? ''}
      defaultPath={props.path}
      options={{
        scrollBeyondLastLine: false,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        minimap: { enabled: false },
        automaticLayout: true,
        tabIndex: props.tabIndex,
        readOnly: props.readOnly,
      }}
      onChange={(value) => props.onChange(value || '')}
      onMount={props.onMount}
      loading={<div className="bg-muted size-full animate-pulse" />}
    />
  );
}
