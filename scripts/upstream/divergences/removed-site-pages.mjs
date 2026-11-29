export default {
  title: "Upstream's site services and company pages removed",
  resolve:
    "Delete again (git rm) whatever upstream changes under client/www/app/getadb, client/www/middleware.ts, " +
    "client/www/app/hiring, client/www/app/privacy, client/www/app/terms, client/www/public/img/hiring, " +
    "client/www/app/about, components/about, public/img/about, public/img/icon/figma-make.svg, " +
    "public/img/landing/dog-post.jpg, public/img/landing/stream-clip.mp4, app/api/webhooks/config, app/recipes, lib/recipes, recipes.ts, " +
    "lib/intern/docs-feedback, components/new-landing/LiveStreamDemo.tsx, lib/intern/skills-frontmatter.md, " +
    "the sandbox play pages hazelcast.tsx and hazelcast-broadcast.tsx, and the files only the deleted pages used: " +
    "components/BrowserChrome.tsx, components/select.tsx, components/new-landing/CopyToClipboardButton.tsx and lib/cel.ts. " +
    "Keep demoConfig out of lib/config.ts and the docs-feedback " +
    "demos out of BatteriesForAI.tsx and product/storage/content.tsx. " +
    "In marketingUi.tsx, new-landing/Footer.tsx, next-sitemap.config.js and intern/og-preview/page.tsx take " +
    "upstream's other changes and keep the hiring, status, privacy and terms links out. Keep pages/debug-uri " +
    "deleted and out of the self-hosted allow-list in next.config.js, and the unreferenced images listed in " +
    "REMOVED_SITE_PATHS deleted. Delete again public/img/landing/{stopa.jpg,joe.jpg,daniel.png,drew.jpg}; " +
    "in the new-landing demos and product/storage/content.tsx keep the personas Ava, Ben, Mia and Leo with " +
    "the avatar-*.svg initials avatars and take upstream's other changes; a new upstream demo persona with a " +
    "photo gets the same treatment. Upstream's people's names and handles in docs, SDK messages and doc comments get the " +
    "same personas (the upstream-people* rules in rename.mjs rewrite the known lines; a new one is written by hand); test data and " +
    "server comments keep upstream's handles.",
};
