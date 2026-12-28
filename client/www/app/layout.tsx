import '../styles/globals.css';
import '../styles/docs/tailwind.css';

import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Providers } from './providers';
import { googleAnalyticsId, isSelfHosted } from '@/lib/config';

const isDev = process.env.NODE_ENV === 'development';

// SidekickDB: metadataBase no longer falls back to upstream's site (unset
// outside Vercel and dev, as in the self-hosted image), the name is SidekickDB,
// and the icons are SidekickDB's mark (brand/mark.svg), linked by the names
// that exist in public/img/icon. The site image (client/Dockerfile.site) sets
// NEXT_PUBLIC_SIDEKICK_SITE_URL, the address its preview image is linked at.
export const metadata: Metadata = {
  metadataBase: process.env.NEXT_PUBLIC_VERCEL_URL
    ? new URL(`https://${process.env.NEXT_PUBLIC_VERCEL_URL}`)
    : isDev
      ? new URL(`http://localhost:${process.env.PORT || 3000}`)
      : process.env.NEXT_PUBLIC_SIDEKICK_SITE_URL
        ? new URL(process.env.NEXT_PUBLIC_SIDEKICK_SITE_URL)
        : undefined,
  applicationName: 'SidekickDB',
  openGraph: {
    type: 'website',
  },
  icons: {
    icon: [
      {
        url: '/img/icon/favicon-96x96.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
      {
        url: '/img/icon/favicon-196x196.png',
        sizes: '196x196',
        type: 'image/png',
      },
      { url: '/img/icon/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/img/icon/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      {
        url: '/img/icon/favicon-128x128.png',
        sizes: '128x128',
        type: 'image/png',
      },
    ],
    apple: [
      { url: '/img/icon/apple-touch-icon-57x57.png', sizes: '57x57' },
      { url: '/img/icon/apple-touch-icon-114x114.png', sizes: '114x114' },
      { url: '/img/icon/apple-touch-icon-72x72.png', sizes: '72x72' },
      { url: '/img/icon/apple-touch-icon-144x144.png', sizes: '144x144' },
      { url: '/img/icon/apple-touch-icon-60x60.png', sizes: '60x60' },
      { url: '/img/icon/apple-touch-icon-120x120.png', sizes: '120x120' },
      { url: '/img/icon/apple-touch-icon-76x76.png', sizes: '76x76' },
      { url: '/img/icon/apple-touch-icon-152x152.png', sizes: '152x152' },
    ],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#ffffff',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          href="/fonts/Switzer-Regular.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/Switzer-Medium.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/Switzer-Semibold.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/Switzer-Bold.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/Switzer-Italic.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        {isSelfHosted && (
          <Script
            src="/publicSelfHostedVariables.js"
            strategy="beforeInteractive"
          />
        )}
        <Providers>{children}</Providers>
        {!isDev && !isSelfHosted && googleAnalyticsId && (
          <GoogleScripts id={googleAnalyticsId} />
        )}
      </body>
    </html>
  );
}

// SidekickDB: the id comes from NEXT_PUBLIC_GOOGLE_ANALYTICS_ID (no default).
function GoogleScripts({ id }: { id: string }) {
  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${id}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', ${JSON.stringify(id)});
        `}
      </Script>
    </>
  );
}
