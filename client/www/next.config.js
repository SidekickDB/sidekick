const path = require('path');
const withMarkdoc = require('@markdoc/next.js');

// SidekickDB: the site image (client/Dockerfile.site) builds the landing site,
// not self-hosted, with NEXT_PUBLIC_SIDEKICK_SITE=true. It needs the standalone
// output too, and an asset prefix (NEXT_PUBLIC_SIDEKICK_SITE_ASSET_PREFIX) so
// its /_next/ files can share a host with the dashboard image's docs.
const isSiteBuild = process.env.NEXT_PUBLIC_SIDEKICK_SITE === 'true';
const siteAssetPrefix = isSiteBuild
  ? process.env.NEXT_PUBLIC_SIDEKICK_SITE_ASSET_PREFIX || undefined
  : undefined;

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.NEXT_PUBLIC_SELF_HOSTED === 'true' || isSiteBuild
    ? { output: 'standalone' }
    : {}),
  ...(siteAssetPrefix ? { assetPrefix: siteAssetPrefix } : {}),
  reactStrictMode: true,
  pageExtensions: ['js', 'jsx', 'ts', 'tsx', 'md'],
  transpilePackages: ['@sidekickdb/components'],
  webpack: (config, { dev }) => {
    // Resolve @sidekickdb/components to source for Fast Refresh in development
    if (dev) {
      const componentsSrc = path.resolve(
        __dirname,
        '../packages/components/src',
      );
      config.resolve.alias['@sidekickdb/components'] = componentsSrc;
      // Also add the @lib alias used within the components package
      config.resolve.alias['@lib'] = componentsSrc;
    }

    // Auto-inject og:image metadata for docs pages.
    // The markdoc loader generates:
    //   export const metadata = frontmatter.nextjs?.metadata;
    // We replace it with a version that merges in the og:image
    // based on the file path, so doc authors don't have to.
    config.module.rules.push({
      test: /\.md$/,
      include: path.resolve(__dirname, 'app/docs'),
      enforce: 'post',
      loader: path.resolve(__dirname, 'lib/docs-og-metadata-loader.js'),
    });

    return config;
  },
  async redirects() {
    const standardRedirects = [
      // SidekickDB: no redirects to upstream's docs and status hosts.
      // SidekickDB: no /pricing redirect; it led to an essay that is removed.
      // Redirect old search-param-based auth doc tabs to route segments
      ...[
        { page: 'apple', values: 'web-popup|web-redirect|native' },
        {
          page: 'google-oauth',
          values: 'web-google-button|web-redirect|rn-web|rn-native',
        },
        { page: 'github-oauth', values: 'web-redirect|rn-web' },
        { page: 'linkedin-oauth', values: 'web-redirect|rn-web' },
      ].map(({ page, values }) => ({
        permanent: true,
        source: `/docs/auth/${page}`,
        has: [{ type: 'query', key: 'method', value: `(?<method>${values})` }],
        destination: `/docs/auth/${page}/:method`,
      })),
      {
        permanent: true,
        source: '/docs/auth/magic-codes',
        has: [
          {
            type: 'query',
            key: 'platform',
            value: '(?<platform>react|react-native|vanilla)',
          },
        ],
        destination: '/docs/auth/magic-codes/:platform',
      },
      // SidekickDB: no examples gallery, so no /examples?tab= redirect.
      // SidekickDB: no /discord redirect to upstream's Discord.
    ];

    if (process.env.NEXT_PUBLIC_SELF_HOSTED === 'true') {
      // SidekickDB: folders of static files the self-hosted dashboard serves
      // (monaco: the code editor, copied by scripts/copy-editor-assets.mjs).
      const selfHostedStaticDirs = [
        '_next',
        'fonts',
        'img',
        'llm-rules',
        'monaco',
      ];
      return [
        ...standardRedirects,
        // redirect any page that isn't /api, /dash, /debug-uri, /docs, /intern, /logout, or /_devtool
        // SidekickDB: the line above is upstream's; this list is narrower. Also keep /platform/oauth,
        // the consent page the server sends platform OAuth users to.
        // SidekickDB: serve only the dashboard, the docs and the admin tools (no /debug-uri: the
        // trace page read upstream's log store and is deleted). /api and the other
        // /intern pages go to /dash too, and so does a path with a dot unless it is a file at the
        // top level or in one of selfHostedStaticDirs (Dockerfile.www copies only the files the
        // dashboard and the docs load).
        {
          permanent: false,
          source: `/((?!dash(?:/.*)?$|docs(?:/.*)?$|intern(?:/(?:storage|restore|deployment-settings))?/?$|logout(?:/.*)?$|platform/oauth(?:/.*)?$|_devtool(?:/.*)?$|(?:${selfHostedStaticDirs.join('|')})/.*$|[^/]+\\.[^/]+$).*)`,
          destination: '/dash',
        },
      ];
    }

    return standardRedirects;
  },
  // Proxy to PostHog to avoid ad blockers
  async rewrites() {
    // SidekickDB: PostHog is off when self-hosted and in the site image; proxy
    // nothing to it.
    if (process.env.NEXT_PUBLIC_SELF_HOSTED === 'true' || isSiteBuild)
      return [];
    return [
      {
        source: '/a/static/:path*',
        destination: 'https://us-assets.i.posthog.com/static/:path*',
      },
      {
        source: '/a/:path*',
        destination: 'https://us.i.posthog.com/:path*',
      },
    ];
  },
  // This is required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
};

module.exports = async () => {
  return withMarkdoc()(nextConfig);
};
