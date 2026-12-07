import { ReactNode, useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import React from 'react';

import { cn } from './ui';
// SidekickDB: the context lives in its own module, which the vendored
// shadcn/ui components import too. The hooks stay exported from here.
import { ShadowRootContext } from './shadow-root';
export {
  usePortalContainer,
  useShadowRoot,
  useShadowDarkMode,
} from './shadow-root';

// SidekickDB: dark mode comes in as a prop (the Explorer passes its own), so
// StyleMe no longer needs to sit inside an Explorer.
export const StyleMe = ({
  children,
  darkMode = false,
}: {
  children: ReactNode;
  darkMode?: boolean;
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const shadowRoot = useRef<ShadowRoot | null>(null);
  const [mountNode, setMountNode] = useState<HTMLDivElement | null>(null);

  // Initialize shadow DOM
  useEffect(() => {
    if (!hostRef.current || mountNode) return;
    let cancelled = false;
    const attach = (myStyles: string) => {
      if (cancelled || !hostRef.current) return;
      try {
        const shadow = hostRef.current.attachShadow({ mode: 'open' });
        shadowRoot.current = shadow;

        const style = document.createElement('style');
        style.textContent = myStyles;
        const container = document.createElement('div');
        // SidekickDB: the shadow root's `body` for the stylesheet
        // (shadow-host.mjs), so the page background and text colour
        // follow the dark class.
        container.setAttribute('data-sidekick-body', '');

        container.setAttribute('class', darkMode ? 'h-full dark' : 'h-full');

        shadow.appendChild(style);
        shadow.appendChild(container);

        setMountNode(container);
      } catch (err) {}
    };
    // SidekickDB: the stylesheet is its own chunk, loaded when a shadow root
    // is made, so pages that never use one do not carry it. If the chunk
    // cannot be loaded, the content still renders, unstyled, rather than
    // leaving an empty box.
    // @ts-ignore
    import('../style.css?inline')
      .then(({ default: myStyles }) => attach(myStyles))
      .catch((err) => {
        console.error('Could not load the stylesheet for the shadow root', err);
        attach('');
      });
    return () => {
      cancelled = true;
    };
  }, [mountNode]);

  // Update dark mode class when darkMode prop changes
  useEffect(() => {
    if (mountNode) {
      mountNode.setAttribute('class', darkMode ? 'h-full dark' : 'h-full');
    }
  }, [darkMode, mountNode]);

  const contextValue = React.useMemo(
    () => ({
      shadowRoot: shadowRoot.current,
      container: mountNode ?? undefined,
      darkMode,
    }),
    [mountNode, darkMode],
  );

  return (
    <div ref={hostRef} style={{ height: '100%' }} className={cn('h-full')}>
      <ShadowRootContext.Provider value={contextValue}>
        {mountNode ? createPortal(children, mountNode) : null}
      </ShadowRootContext.Provider>
    </div>
  );
};
