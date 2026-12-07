import { RefObject, useEffect } from 'react';

// SidekickDB: React 19's useRef(null) gives RefObject<T | null>.
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  callback: () => void,
) {
  const handleClick = (e: MouseEvent) => {
    if (
      ref.current &&
      e.target instanceof HTMLElement &&
      !ref.current.contains(e.target)
    ) {
      callback();
    }
  };

  useEffect(() => {
    document.addEventListener('click', handleClick);
    return () => {
      document.removeEventListener('click', handleClick);
    };
  });
}
