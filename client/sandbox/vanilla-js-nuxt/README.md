<!-- SidekickDB: a repro of an issue reported upstream, kept as a sandbox. -->

# `id()` in a Nuxt server endpoint

A repro of an issue reported upstream: `id()` threw `dist$1.id is not a function`
when called in a Nuxt server endpoint, while it worked client-side.

## Key Files of Interest

- [app.vue](/app.vue): Calls the test API endpoint and logs IDs generated client-side.
- [server/api/createId.ts](/server/api/createId.ts): Calls `id()` from `@sidekickdb/core` on the server and returns the result, or the error message.

## Reproduction Steps

Install dependencies:

```bash
# pnpm
pnpm install
```

Start the development server:

```bash
# pnpm
pnpm dev
```

Then, clicking the button on the page will trigger the API call and print the error on the scren. Inspecting the browser console or server console in your IDE will reveal more detailed logs.
