import { MoonIcon, SunIcon } from 'lucide-react';
import { Button } from '@/components/dash/ui';
// SidekickDB: the hook lives in ./darkMode, which imports no control.
import { useDarkMode } from './darkMode';

export { getDefaultDarkMode, useDarkMode } from './darkMode';

export function DarkModeToggle() {
  const { darkMode, toggleDarkMode } = useDarkMode();

  return (
    <Button
      size="nano"
      variant="subtle"
      className="text-muted-foreground size-7 px-0"
      onClick={toggleDarkMode}
      aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {darkMode ? (
        <SunIcon className="size-4" />
      ) : (
        <MoonIcon className="size-4" />
      )}
    </Button>
  );
}
