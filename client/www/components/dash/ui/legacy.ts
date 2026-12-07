// SidekickDB: the Radix tooltips and menus, for the dashboard files whose call
// sites still use their API (`asChild`, `onSelect`, `delayDuration`). Each
// screen's card moves its file to the stock parts in '@/components/dash/ui';
// then this file (components/dash/ui/legacy.ts) goes.

export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui';

// The components package's menu (Webhooks).
export {
  DropdownMenu as UiDropdownMenu,
  DropdownMenuContent as UiDropdownMenuContent,
  DropdownMenuItem as UiDropdownMenuItem,
  DropdownMenuSeparator as UiDropdownMenuSeparator,
  DropdownMenuTrigger as UiDropdownMenuTrigger,
} from '@/components/ui';

// The site's own menu in components/DropdownMenu.tsx (Backups, Members,
// MemberMenu).
export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/DropdownMenu';
