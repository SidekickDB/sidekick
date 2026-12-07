// SidekickDB: the dark mode hook, apart from the toggle button, so that
// pages/_app.tsx (through components/dash/BackupDownloadDialog.tsx) does not
// pull the dashboard's controls into every page.
import { atom, useAtom } from 'jotai';
import { useRouter } from 'next/router';

export const getDefaultDarkMode = (): boolean => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('darkMode');
    if (saved !== null) {
      return JSON.parse(saved);
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
};

const darkModeAtom = atom(getDefaultDarkMode());

export function useDarkMode() {
  const router = useRouter();
  const [darkMode, setDarkMode] = useAtom(darkModeAtom);

  const toggleDarkMode = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);

    // Save to localStorage
    if (typeof window !== 'undefined') {
      localStorage.setItem('darkMode', JSON.stringify(newMode));
    }

    // Send message to any iframes (like devtool)
    const iframes = document.querySelectorAll('iframe');
    iframes.forEach((iframe) => {
      try {
        iframe.contentWindow?.postMessage(
          { type: 'darkModeChange', darkMode: newMode },
          '*',
        );
      } catch (e) {
        // Ignore cross-origin errors
      }
    });
  };

  return {
    // we use this hook outside of tailwind for things like monaco
    darkMode: router.pathname.startsWith('/dash') ? darkMode : false,
    toggleDarkMode,
  } as const;
}
