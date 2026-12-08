// SidekickDB: the shadow root StyleMe renders into, for the components that
// portal (dialogs, menus, selects, tooltips). Kept apart from StyleMe so the
// vendored shadcn/ui components do not import the Explorer.
import { createContext, useContext } from 'react';

type ShadowRootContextType = {
  shadowRoot: ShadowRoot | null;
  container: HTMLDivElement | undefined;
  darkMode: boolean;
};

export const ShadowRootContext = createContext<ShadowRootContextType>({
  shadowRoot: null,
  container: undefined,
  darkMode: false,
});

/**
 * The element to portal popups into: the container div inside the shadow
 * root, which carries the `dark` class, so popups get the theme too.
 * Outside shadow DOM it is undefined, which both Base UI and Radix read as
 * document.body. Base UI reads an explicit null as "no container yet" and
 * renders no popup at all.
 */
export function usePortalContainer(): HTMLDivElement | undefined {
  return useContext(ShadowRootContext).container;
}

/** The same container, under the name the package's Radix controls use. */
export const useShadowRoot = usePortalContainer;

/**
 * Returns the dark mode state from the shadow root context.
 * Used by portaled components to apply dark mode styles.
 */
export function useShadowDarkMode(): boolean {
  return useContext(ShadowRootContext).darkMode;
}
