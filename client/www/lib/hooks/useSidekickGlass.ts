// SidekickDB: the Solid Glass style (styles/sidekick-glass.css) applies while
// a dashboard page is mounted. The class is on <html> so that dialogs and
// menus, which render into <body>, get it too.
import { useEffect } from 'react';

export function useSidekickGlass() {
  useEffect(() => {
    document.documentElement.classList.add('sidekick-glass');
    return () => document.documentElement.classList.remove('sidekick-glass');
  }, []);
}
