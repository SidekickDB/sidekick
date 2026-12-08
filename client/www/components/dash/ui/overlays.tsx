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

// Where focus goes back to when a dialog closes: the element that had focus
// when it opened. A dialog opened from a menu item would send it to an item
// that is gone by then, so it goes back to the button that opened the menu.
// With nothing focused at opening (the document's body), there is no target:
// Base UI's default then applies, instead of focus jumping to the top of the
// page.
export function returnFocusTarget(
  opener: Element | null | undefined,
): HTMLElement | null {
  const doc = opener?.ownerDocument;
  if (
    !opener ||
    !doc ||
    opener === doc.body ||
    opener === doc.documentElement
  ) {
    return null;
  }
  const menu = opener.closest('[role="menu"]');
  const triggerId = menu?.getAttribute('aria-labelledby');
  if (menu && triggerId) {
    return doc.getElementById(triggerId);
  }
  return opener as HTMLElement;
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
  const returnTo = React.useRef<HTMLElement | null>(null);
  const wasOpen = React.useRef(false);
  // Read while rendering the opening: by the time effects run, the dialog
  // may already have taken focus.
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    returnTo.current = returnFocusTarget(document.activeElement);
  }
  wasOpen.current = open;

  return (
    <StockDialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!hideCloseButton}
        // The default (the element focused at opening) when it is gone.
        finalFocus={() =>
          returnTo.current?.isConnected ? returnTo.current : true
        }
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
