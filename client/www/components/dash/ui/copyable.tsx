'use client';

import * as React from 'react';
import clsx from 'clsx';
import { cn } from 'cn';
import copy from 'copy-to-clipboard';
import {
  ClipboardDocumentIcon,
  EyeIcon,
  EyeSlashIcon,
} from '@heroicons/react/24/solid';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/shadcn/ui/tooltip';
import { redactedValue } from '@/components/ui';

// The value, copied on click when no text is selected, with a "Copied!"
// tooltip. The markup of the components package's Copyable and
// SmallCopyable, on the stock tooltip.
function CopyableValue({
  value,
  hidden,
  multiline,
  onCopy,
}: {
  value: string;
  hidden?: boolean;
  multiline?: boolean;
  onCopy?: () => void;
}) {
  const [tooltipOpen, setTooltipOpen] = React.useState(false);

  return (
    <Tooltip open={tooltipOpen}>
      <TooltipTrigger
        render={
          <pre
            className={clsx('flex-1 cursor-pointer px-2 py-1.5 select-text', {
              truncate: !multiline,
              'break-all whitespace-pre-wrap': multiline,
            })}
            title={hidden ? 'Copy to clipboard' : value}
            onClick={() => {
              // Only copy if no text is selected
              const selection = window.getSelection();
              if (!selection || selection.toString().length === 0) {
                window.navigator.clipboard.writeText(value);
                setTooltipOpen(true);
                setTimeout(() => setTooltipOpen(false), 1000);
                onCopy?.();
              }
            }}
          />
        }
      >
        {hidden ? redactedValue(value) : value}
      </TooltipTrigger>
      <TooltipContent side="bottom">Copied!</TooltipContent>
    </Tooltip>
  );
}

export function SmallCopyable({
  value,
  label,
  size = 'normal',
  defaultHidden,
  hideValue,
  onChangeHideValue,
  multiline = false,
}: {
  value: string;
  label?: string;
  size?: 'normal' | 'large';
  defaultHidden?: boolean;
  hideValue?: boolean;
  onChangeHideValue?: () => void;
  multiline?: boolean;
}) {
  const [hidden, setHidden] = React.useState(defaultHidden);
  const handleChangeHideValue =
    onChangeHideValue || (defaultHidden ? () => setHidden(!hidden) : null);

  return (
    <div className="flex items-center rounded font-mono text-xs opacity-70">
      {label ? (
        <div
          className="py-1.5 opacity-50"
          style={{
            borderTopLeftRadius: 'calc(0.25rem - 1px)',
            borderBottomLeftRadius: 'calc(0.25rem - 1px)',
          }}
        >
          {label}:
        </div>
      ) : null}
      <CopyableValue
        value={value}
        hidden={hideValue || hidden}
        multiline={multiline}
      />
      <div className="">
        {!!handleChangeHideValue && (
          <button
            onClick={handleChangeHideValue}
            className={cn(
              'flex items-center gap-x-1 rounded-sm px-2 py-1 opacity-50 transition-colors hover:bg-gray-50 dark:hover:bg-neutral-700',
              { 'text-xs': size === 'normal', 'text-sm': size === 'large' },
            )}
          >
            {hideValue || hidden ? (
              <EyeSlashIcon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <EyeIcon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export function Copyable({
  value,
  label,
  size = 'normal',
  defaultHidden,
  hideValue,
  onChangeHideValue,
  multiline,
  onCopy,
}: {
  value: string;
  label?: React.ReactNode;
  size?: 'normal' | 'large';
  defaultHidden?: boolean;
  hideValue?: boolean;
  onChangeHideValue?: () => void;
  multiline?: boolean;
  onCopy?: () => void;
}) {
  const [hidden, setHidden] = React.useState(defaultHidden);
  const [copyLabel, setCopyLabel] = React.useState('Copy');
  const handleChangeHideValue =
    onChangeHideValue || (defaultHidden ? () => setHidden(!hidden) : null);

  return (
    <div
      className={cn(
        'flex items-center rounded border bg-white font-mono dark:border-neutral-700 dark:bg-neutral-800',
        {
          'text-sm': size === 'normal',
          'text-base': size === 'large',
        },
      )}
    >
      {label ? (
        <div
          className="border-r bg-gray-50 px-3 py-1.5 dark:border-r-neutral-700 dark:bg-neutral-700"
          style={{
            borderTopLeftRadius: 'calc(0.25rem - 1px)',
            borderBottomLeftRadius: 'calc(0.25rem - 1px)',
          }}
        >
          {label}
        </div>
      ) : null}
      <CopyableValue
        value={value}
        hidden={hideValue || hidden}
        multiline={multiline}
        onCopy={onCopy}
      />
      <div className="flex gap-1 px-1">
        {!!handleChangeHideValue && (
          <button
            onClick={handleChangeHideValue}
            className={cn(
              'flex items-center gap-x-1 rounded-sm bg-white px-2 py-1 ring-1 ring-gray-300 ring-inset hover:bg-gray-50 dark:bg-neutral-600/20 dark:ring-neutral-600 dark:hover:bg-neutral-600',
              { 'text-xs': size === 'normal', 'text-sm': size === 'large' },
            )}
          >
            {hideValue || hidden ? (
              <EyeSlashIcon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <EyeIcon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}
        <button
          onClick={() => {
            copy(value);
            setCopyLabel('Copied!');
            setTimeout(() => {
              setCopyLabel('Copy');
            }, 2500);
          }}
          className={cn(
            'flex items-center gap-x-1 rounded-sm bg-white px-2 py-1 ring-1 ring-gray-300 ring-inset hover:bg-gray-50 dark:bg-neutral-600/20 dark:ring-neutral-600 dark:hover:bg-neutral-600',
            { 'text-xs': size === 'normal', 'text-sm': size === 'large' },
          )}
        >
          <ClipboardDocumentIcon
            className="-ml-0.5 h-4 w-4"
            aria-hidden="true"
          />
          {copyLabel}
        </button>
      </div>
    </div>
  );
}
