// SidekickDB: the stock shadcn/ui Base UI components in the Solid Glass
// material, to check the style on a build. Not linked from the dashboard.
import Head from 'next/head';
import { useEffect, useState } from 'react';
import { ChevronDownIcon, SettingsIcon } from 'lucide-react';
import { asClientOnlyPage } from '@/components/clientOnlyPage';
import Auth from '@/components/dash/Auth';
import { useDarkMode } from '@/components/dash/DarkModeToggle';
import { useAuthToken } from '@/lib/auth';
import { useSidekickGlass } from '@/lib/hooks/useSidekickGlass';
import { Badge } from '@/components/shadcn/ui/badge';
import { Button } from '@/components/shadcn/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/shadcn/ui/card';
import { Checkbox } from '@/components/shadcn/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/shadcn/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/shadcn/ui/dropdown-menu';
import { Input } from '@/components/shadcn/ui/input';
import { Label } from '@/components/shadcn/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/shadcn/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/shadcn/ui/select';
import { Separator } from '@/components/shadcn/ui/separator';
import { Switch } from '@/components/shadcn/ui/switch';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/shadcn/ui/tabs';
import { Textarea } from '@/components/shadcn/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/shadcn/ui/tooltip';

const variants = [
  'default',
  'secondary',
  'outline',
  'ghost',
  'destructive',
  'link',
] as const;
const sizes = ['xs', 'sm', 'default', 'lg'] as const;
const regions = [
  { label: 'Europe', value: 'eu' },
  { label: 'North America', value: 'na' },
  { label: 'Asia Pacific', value: 'apac' },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-muted-foreground text-sm font-medium">{title}</h2>
      {children}
    </section>
  );
}

function Components() {
  const { darkMode, toggleDarkMode } = useDarkMode();
  const [showBadges, setShowBadges] = useState(true);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light';
  }, [darkMode]);

  return (
    <TooltipProvider>
      <main className="mx-auto max-w-4xl space-y-8 p-8">
        <header className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Solid Glass</h1>
            <p className="text-muted-foreground text-sm">
              Stock shadcn/ui components on Base UI.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="theme">Dark</Label>
            <Switch
              id="theme"
              checked={darkMode}
              onCheckedChange={toggleDarkMode}
            />
          </div>
        </header>

        <Section title="Buttons">
          {variants.map((variant) => (
            <div key={variant} className="flex flex-wrap items-center gap-2">
              {sizes.map((size) => (
                <Button key={size} variant={variant} size={size}>
                  {variant} {size}
                </Button>
              ))}
              <Button variant={variant} size="icon" aria-label="Settings">
                <SettingsIcon />
              </Button>
              <Button variant={variant} disabled>
                disabled
              </Button>
            </div>
          ))}
        </Section>

        <Section title="Badges">
          <div className="flex flex-wrap gap-2">
            <Badge>Default</Badge>
            <Badge variant="secondary">Secondary</Badge>
            <Badge variant="outline">Outline</Badge>
            <Badge variant="destructive">Destructive</Badge>
          </div>
        </Section>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Create an app</CardTitle>
              <CardDescription>A card, with the form controls.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" placeholder="my-app" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="notes">Notes</Label>
                <Textarea id="notes" placeholder="What it is for" />
              </div>
              <div className="space-y-2">
                <Label>Region</Label>
                <Select items={regions} defaultValue="eu">
                  <SelectTrigger className="w-full" id="region">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {regions.map((region) => (
                      <SelectItem key={region.value} value={region.value}>
                        {region.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="terms" />
                <Label htmlFor="terms">Accept the terms</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="notify" />
                <Label htmlFor="notify">Email me</Label>
              </div>
            </CardContent>
            <CardFooter className="justify-end gap-2">
              <Button variant="outline">Cancel</Button>
              <Button>Create</Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Overlays</CardTitle>
              <CardDescription>
                Menus, popovers, tooltips, dialogs.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="outline" id="menu-trigger" />}
                >
                  Menu <ChevronDownIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>App</DropdownMenuLabel>
                    <DropdownMenuItem>Explorer</DropdownMenuItem>
                    <DropdownMenuItem>Schema</DropdownMenuItem>
                    <DropdownMenuItem>Permissions</DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuCheckboxItem
                    checked={showBadges}
                    onCheckedChange={setShowBadges}
                  >
                    Show badges
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive">
                    Delete app
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Popover>
                <PopoverTrigger
                  render={<Button variant="outline" id="popover-trigger" />}
                >
                  Popover
                </PopoverTrigger>
                <PopoverContent>
                  <PopoverHeader>
                    <PopoverTitle>Popover</PopoverTitle>
                    <PopoverDescription>
                      The thickest pane, like menus.
                    </PopoverDescription>
                  </PopoverHeader>
                </PopoverContent>
              </Popover>

              <Tooltip>
                <TooltipTrigger
                  render={<Button variant="outline" id="tooltip-trigger" />}
                >
                  Tooltip
                </TooltipTrigger>
                <TooltipContent>A tooltip</TooltipContent>
              </Tooltip>

              <Dialog>
                <DialogTrigger render={<Button id="dialog-trigger" />}>
                  Dialog
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Delete this app?</DialogTitle>
                    <DialogDescription>
                      Its data and its schema are removed.
                    </DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose render={<Button variant="outline" />}>
                      Cancel
                    </DialogClose>
                    <Button variant="destructive">Delete</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardContent>
          </Card>
        </div>

        <Separator />

        <Section title="Tabs">
          <Tabs defaultValue="explorer">
            <TabsList>
              <TabsTrigger value="explorer">Explorer</TabsTrigger>
              <TabsTrigger value="schema">Schema</TabsTrigger>
              <TabsTrigger value="perms">Permissions</TabsTrigger>
            </TabsList>
            <TabsContent value="explorer" className="text-sm">
              Namespaces and their rows.
            </TabsContent>
            <TabsContent value="schema" className="text-sm">
              Attributes and links.
            </TabsContent>
            <TabsContent value="perms" className="text-sm">
              Rules for each namespace.
            </TabsContent>
          </Tabs>
          <p className="font-mono text-sm">Geist Mono: appId 1234-abcd</p>
        </Section>
      </main>
    </TooltipProvider>
  );
}

function GlassPage() {
  const token = useAuthToken();
  useSidekickGlass();
  return (
    <>
      <Head>
        <title>Solid Glass</title>
        <meta name="robots" content="noindex" />
      </Head>
      {token ? <Components /> : <Auth />}
    </>
  );
}

export default asClientOnlyPage(GlassPage);
