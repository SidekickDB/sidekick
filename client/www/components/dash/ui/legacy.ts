// SidekickDB: the Radix tooltips and menus, whose API (`asChild`, `onSelect`,
// `delayDuration`) differs from the stock parts in '@/components/dash/ui'. No
// dashboard file imports this file (components/dash/ui/legacy.ts) any more,
// neither its tooltips nor its menus: every screen is on the stock parts. Only
// __tests__/dash-ui.test.tsx imports keepFocusInOpenDialog; the file goes once
// that test no longer needs it.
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
