// SidekickDB: the dashboard's controls. Dashboard files import controls from
// here instead of '@/components/ui', so they move to the Base UI shadcn
// components (components/shadcn/ui) while docs and landing pages keep the
// old ones. This module must not import styles/dashboard.css: _app.tsx
// reaches it on every page through components/dash/DarkModeToggle.tsx.

export { Button, IconButton, ActionButton } from './button';
export { Label, TextInput, TextArea, Checkbox, Select } from './fields';
export { Switch } from '@/components/shadcn/ui/switch';
export { Badge } from '@/components/shadcn/ui/badge';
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

// Not moved yet: overlays, tabs and the other Radix and Headless UI controls.
export {
  Copyable,
  Dialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  InfoTip,
  ProgressButton,
  SmallCopyable,
  TabBar,
  ToggleGroup,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  useDialog,
} from '@/components/ui';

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
