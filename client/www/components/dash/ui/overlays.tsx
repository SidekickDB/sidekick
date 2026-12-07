'use client';

import * as React from 'react';
import { cn } from 'cn';
import { InfoIcon } from 'lucide-react';
import {
  Dialog as StockDialog,
  DialogContent,
  DialogTitle,
} from '@/components/shadcn/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/shadcn/ui/popover';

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

// The dashboard's dialog props, kept so call sites do not change. The title is
// read by screen readers only, as before.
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
