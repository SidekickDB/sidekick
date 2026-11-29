export default {
  title: "Upstream's site services and company pages removed",
  resolve:
    "Delete again (git rm) whatever upstream changes under client/www/app/getadb, client/www/middleware.ts, " +
    "client/www/app/hiring, client/www/app/privacy, client/www/app/terms and client/www/public/img/hiring. " +
    "In marketingUi.tsx, new-landing/Footer.tsx, next-sitemap.config.js and intern/og-preview/page.tsx take " +
    "upstream's other changes and keep the hiring, status, privacy and terms links out.",
};
