export default {
  title: "Upstream history content removed: essays and emails and timeline and video",
  resolve:
    "Delete on sight whatever upstream adds or changes under client/www/_posts, client/www/_emails, " +
    "public/img/emails, public/img/essays, public/posts and public/video-previews, and the files that only " +
    "serve them (a modify/delete conflict: git rm it): the essay and email pages, lib/posts.ts, " +
    "lib/postUtils.ts, lib/emails.js, components/essays, pages/launch-todo, scripts/gen-rss.ts, " +
    "server/src/sidekick/scripts/newsletter.clj. Keep the timeline out of app/about/content.tsx, the video " +
    "out of components/new-landing/Hero.tsx and the /essays links out of the navigation and footer; take " +
    "upstream's other changes in those files. `git grep -n '_posts\\|_emails' -- client/www` must print nothing.",
};
