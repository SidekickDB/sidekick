'use client';

import * as React from 'react';
import clsx from 'clsx';
import { cn } from 'cn';
import copy from 'copy-to-clipboard';
import { CopyIcon, EyeIcon, EyeOffIcon } from 'lucide-react';
import { Button } from '@/components/shadcn/ui/button';
import {
  InputGroup,
  InputGroupAddon,
} from '@/components/shadcn/ui/input-group';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/shadcn/ui/tooltip';
import { redactedValue } from './content';

// The value, copied on click when no text is selected, with a "Copied!"
// tooltip. The components package's Copyable and SmallCopyable on the stock
// tooltip, input group and buttons, in Solid Glass's colour tokens.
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
    <div className="text-muted-foreground flex items-center font-mono text-xs">
      {label ? <div className="py-1.5">{label}:</div> : null}
      <CopyableValue
        value={value}
        hidden={hideValue || hidden}
        multiline={multiline}
      />
      {!!handleChangeHideValue && (
        <HideButton
          hidden={!!(hideValue || hidden)}
          onClick={handleChangeHideValue}
        />
      )}
    </div>
  );
}

function HideButton({
  hidden,
  onClick,
}: {
  hidden: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={hidden ? 'Show value' : 'Hide value'}
      onClick={onClick}
    >
      {hidden ? (
        <EyeOffIcon className="size-4" aria-hidden="true" />
      ) : (
        <EyeIcon className="size-4" aria-hidden="true" />
      )}
    </Button>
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
    <InputGroup
      className={cn('h-auto font-mono', {
        'text-sm': size === 'normal',
        'text-base': size === 'large',
      })}
    >
      {label ? (
        <InputGroupAddon className="border-border text-foreground self-stretch border-r pr-3 font-mono [font-size:inherit] font-normal">
          {label}
        </InputGroupAddon>
      ) : null}
      <CopyableValue
        value={value}
        hidden={hideValue || hidden}
        multiline={multiline}
        onCopy={onCopy}
      />
      <div className="flex gap-1 px-1">
        {!!handleChangeHideValue && (
          <HideButton
            hidden={!!(hideValue || hidden)}
            onClick={handleChangeHideValue}
          />
        )}
        <Button
          variant="outline"
          size={size === 'large' ? 'sm' : 'xs'}
          onClick={() => {
            copy(value);
            setCopyLabel('Copied!');
            setTimeout(() => {
              setCopyLabel('Copy');
            }, 2500);
          }}
        >
          <CopyIcon aria-hidden="true" />
          {copyLabel}
        </Button>
      </div>
    </InputGroup>
  );
}
