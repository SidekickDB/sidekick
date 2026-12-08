// SidekickDB: the dashboard's controls. Dashboard files import controls from
// here instead of '@/components/ui', so they move to the Base UI shadcn
// components (components/shadcn/ui) while docs and landing pages keep the
// old ones. This module must not import styles/dashboard.css: _app.tsx
// reaches it on every page through components/dash/DarkModeToggle.tsx.

export { Button, IconButton, ActionButton } from './button';
export { Label, TextInput, TextArea, Checkbox, Select } from './fields';
export { Switch } from '@/components/shadcn/ui/switch';
export { Badge } from './badge';
export {
  Select as BaseSelect,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/shadcn/ui/select';

export { Dialog, useDialog, InfoTip } from './overlays';
export { TabBar, ToggleGroup } from './tabs';
export { Copyable, SmallCopyable } from './copyable';

// Stock parts under their own names. The Radix tooltips and menus that some
// screens still use are in './legacy'.
export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/shadcn/ui/tooltip';
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/shadcn/ui/dropdown-menu';
export {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/shadcn/ui/popover';
export {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/shadcn/ui/collapsible';
export {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
} from '@/components/shadcn/ui/combobox';
export {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/shadcn/ui/tabs';
export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/shadcn/ui/card';
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/shadcn/ui/table';
export {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemHeader,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from '@/components/shadcn/ui/item';
export { buttonVariants } from '@/components/shadcn/ui/button';
export { Separator } from '@/components/shadcn/ui/separator';
export {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from '@/components/shadcn/ui/sidebar';
export {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/shadcn/ui/input-group';

// Not moved yet.
export { ProgressButton } from '@/components/ui';

// Stays custom.
export {
  ActionForm,
  BlockHeading,
  CodeEditor,
  Content,
  Copytext,
  Divider,
  Fence,
  FullscreenLoading,
  Group,
  Hint,
  JSONDiffEditor,
  JSONEditor,
  LogoIcon,
  NavTabBar,
  ScreenHeading,
  SectionHeading,
  Stack,
  SubsectionHeading,
  ToggleCollection,
  cn,
  redactedValue,
  twel,
  type FenceLanguage,
  type TabButton,
  type TabItem,
} from '@/components/ui';
