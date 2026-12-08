'use client';

import * as React from 'react';
import type { ClassValue } from 'clsx';
import { cn } from 'cn';
import copy from 'copy-to-clipboard';
import { CheckIcon, CopyIcon } from 'lucide-react';

// The text helpers of the components package, on Solid Glass's colour tokens
// instead of greys.

export function twel<T = {}>(el: string, cls: ClassValue[] | ClassValue) {
  return function (
    props: { className?: string; children: React.ReactNode } & T,
  ) {
    return React.createElement(el, {
      ...props,
      className: cn(cls, props.className),
    });
  };
}

export const Stack = twel('div', 'flex flex-col gap-2');

// Prose whose colours are the tokens, so it reads in both themes.
export const Content = twel('div', [
  'prose',
  '[--tw-prose-body:var(--muted-foreground)]',
  '[--tw-prose-bullets:var(--muted-foreground)]',
  '[--tw-prose-counters:var(--muted-foreground)]',
  '[--tw-prose-captions:var(--muted-foreground)]',
  '[--tw-prose-headings:var(--foreground)]',
  '[--tw-prose-lead:var(--foreground)]',
  '[--tw-prose-bold:var(--foreground)]',
  '[--tw-prose-links:var(--foreground)]',
  '[--tw-prose-code:var(--foreground)]',
  '[--tw-prose-quotes:var(--foreground)]',
  '[--tw-prose-kbd:var(--foreground)]',
  '[--tw-prose-pre-code:var(--foreground)]',
  '[--tw-prose-pre-bg:var(--muted)]',
  '[--tw-prose-hr:var(--border)]',
  '[--tw-prose-quote-borders:var(--border)]',
  '[--tw-prose-th-borders:var(--border)]',
  '[--tw-prose-td-borders:var(--border)]',
]);
export const ScreenHeading = twel('div', 'text-2xl font-bold');
export const SectionHeading = twel('div', 'text-xl font-bold');
export const SubsectionHeading = twel('div', 'text-lg');
export const BlockHeading = twel('div', 'text-md font-bold');

/**
 * @deprecated Use `useForm` with a regular `<form>` and` <Button type="submit">` instead
 */
export function ActionForm({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <form onSubmit={(e) => e.preventDefault()} className={className}>
      {children}
    </form>
  );
}

export function redactedValue(v: string): string {
  if (v.length === 36 && v.indexOf('-') === 8) {
    // Probably a uuid, so preserve the dashes
    return v.replaceAll(/[^-]/g, '*');
  }
  return v.replaceAll(/./g, '*');
}

export function Divider({
  children,
  className,
}: React.PropsWithChildren<{ className?: string }>) {
  return (
    <div className={cn('flex items-center justify-center', className)}>
      <div aria-hidden="true" className="bg-border h-px w-full" />
      {children}
      <div aria-hidden="true" className="bg-border h-px w-full" />
    </div>
  );
}

export function Copytext({ value }: { value: string }) {
  const [showCopied, setShowCopied] = React.useState(false);

  const onCopy = () => {
    if (copy(value)) {
      setShowCopied(true);
      setTimeout(() => {
        setShowCopied(false);
      }, 2500);
    }
  };

  return (
    <span className="bg-muted text-foreground inline-flex items-center gap-1 rounded-sm px-2 text-sm">
      <code
        className="truncate"
        onClick={(e) => {
          const selection = window.getSelection();
          if (!selection) return;
          // Select the whole value.
          selection.selectAllChildren(e.currentTarget);
        }}
      >
        {value}
      </code>
      <button
        type="button"
        aria-label={showCopied ? 'Copied' : 'Copy'}
        className="text-muted-foreground hover:text-foreground cursor-pointer"
        onClick={onCopy}
      >
        {showCopied ? (
          <CheckIcon className="size-[1em]" aria-hidden="true" />
        ) : (
          <CopyIcon className="size-[1em]" aria-hidden="true" />
        )}
      </button>
    </span>
  );
}
