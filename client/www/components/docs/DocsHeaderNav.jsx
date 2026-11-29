// SidekickDB: the docs are served by the self-hosted dashboard, where
// upstream's marketing nav (upstream's logo, site links, GitHub) would present
// the product as upstream's. Self-hosted, the header is SidekickDB's wordmark
// linking to the dashboard, plus the same mobile menu.
import { useEffect, useState } from 'react';
import NextLink from 'next/link';
import clsx from 'clsx';
import { Bars3Icon, XMarkIcon } from '@heroicons/react/24/solid';
import { BareNav } from '@/components/marketingUi';
import { isSelfHosted } from '@/lib/config';

// SidekickDB: the wordmark (brand/wordmark-on-light.svg). The header
// background stays light in every theme, so there is no dark variant.
function TextLogo() {
  return (
    <NextLink href="/dash" aria-label="SidekickDB" className="flex">
      <svg
        viewBox="-1 -1 189.14 26"
        className="h-5 w-auto"
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle
          cx="12"
          cy="14"
          r="9"
          fill="none"
          strokeWidth="4"
          stroke="#0b8a74"
        />
        <circle cx="25.5" cy="3.5" r="3.5" fill="#0b8a74" />
        <path
          fill="none"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          stroke="#1f2328"
          d="M46.33 4.5A5 5 0 1 0 42 12A5 5 0 1 1 37.67 19.5M53.4 10V22M72.3 2V22M72.3 16A6 6 0 0 0 60.3 16A6 6 0 0 0 72.3 16M78.7 16H90.7A6 6 0 1 0 88.94 20.24M97.1 2V22M106.1 10L97.1 18M100.7 14.8L106.6 22M112.2 10V22M129.34 11.76A6 6 0 1 0 129.34 20.24M135.34 2V22M144.34 10L135.34 18M138.94 14.8L144.84 22M150.44 2H156.44A10 10 0 0 1 156.44 22H150.44ZM172.84 22V2H179.34A5 5 0 0 1 179.34 12H172.84M179.34 12H180.34A5 5 0 0 1 180.34 22H172.84"
        />
        <g fill="#1f2328">
          <circle cx="53.4" cy="3.6" r="2.2" />
          <circle cx="112.2" cy="3.6" r="2.2" />
        </g>
      </svg>
    </NextLink>
  );
}

export function DocsHeaderNav({ children }) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    if (!isSelfHosted) return;
    document.body.style.overflow = isOpen ? 'hidden' : 'auto';
  }, [isOpen]);

  if (!isSelfHosted) return <BareNav>{children}</BareNav>;

  return (
    <div className="flex flex-row items-center justify-between gap-4 text-lg md:text-base">
      <TextLogo />
      <button className="md:hidden" onClick={() => setIsOpen(true)}>
        <Bars3Icon height="1em" />
      </button>
      <div
        className={clsx(
          'fixed inset-0 z-40 flex-col items-start gap-6 overflow-y-scroll bg-white/90 px-8 py-4 backdrop-blur-md md:hidden',
          isOpen ? 'flex' : 'hidden',
        )}
        onClick={() => setIsOpen(false)}
      >
        <div className="flex justify-between self-stretch">
          <TextLogo />
          <button className="z-50 mt-0.5" onClick={() => setIsOpen(false)}>
            <XMarkIcon height="1em" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
