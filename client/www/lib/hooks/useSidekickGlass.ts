// SidekickDB: the dashboard's style. Importing this module loads
// styles/dashboard.css (Solid Glass), and the hook puts `sidekick-glass` on
// <html> for the bridge rules in styles/sidekick-glass.css. The two go
// together: a page that calls the hook gets both. The class is on <html> so
// that dialogs and menus, which render into <body>, get it too.
import '@/styles/dashboard.css';
import { useEffect } from 'react';

export function useSidekickGlass() {
  useEffect(() => {
    document.documentElement.classList.add('sidekick-glass');
    return () => document.documentElement.classList.remove('sidekick-glass');
  }, []);
}
