import { SunIcon, MoonIcon } from '@heroicons/react/24/solid';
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
      className="rounded-sm bg-transparent py-2"
      onClick={toggleDarkMode}
      aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {darkMode ? (
        <SunIcon className="h-5 w-5 opacity-50" />
      ) : (
        <MoonIcon className="h-4 w-4 opacity-40" />
      )}
    </Button>
  );
}
