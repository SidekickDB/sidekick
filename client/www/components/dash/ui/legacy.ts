// SidekickDB: the Radix tooltips and menus, for the dashboard files whose call
// sites still use their API (`asChild`, `onSelect`, `delayDuration`). Each
// screen's card moves its file to the stock parts in '@/components/dash/ui';
// then this file (components/dash/ui/legacy.ts) goes.
import * as React from 'react';
import { DropdownMenuContent as UiContent } from '@/components/ui';
import { DropdownMenuContent as SiteContent } from '@/components/DropdownMenu';

export { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui';

// A Radix menu puts focus back on its trigger once it has closed. When one of
// its items opened a dialog, that would take focus out of the dialog, which
// has already moved focus inside: then the menu leaves focus alone, and the
// dialog sends it to the menu's trigger when it closes.
export function keepFocusInOpenDialog(event: Event) {
  if (document.querySelector('[data-slot="dialog-content"]')) {
    event.preventDefault();
  }
}

function keepingDialogFocus<
  P extends { onCloseAutoFocus?: (event: Event) => void },
>(Content: React.ComponentType<P>) {
  return function DropdownMenuContent(props: P) {
    return React.createElement(Content, {
      ...props,
      onCloseAutoFocus: (event: Event) => {
        props.onCloseAutoFocus?.(event);
        keepFocusInOpenDialog(event);
      },
    });
  };
}

// The components package's menu. No dashboard file imports it any more.
export {
  DropdownMenu as UiDropdownMenu,
  DropdownMenuItem as UiDropdownMenuItem,
  DropdownMenuTrigger as UiDropdownMenuTrigger,
} from '@/components/ui';
export const UiDropdownMenuContent = keepingDialogFocus(UiContent);

// The site's own menu in components/DropdownMenu.tsx. No dashboard file
// imports it any more.
export {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/DropdownMenu';
export const DropdownMenuContent = keepingDialogFocus(SiteContent);
