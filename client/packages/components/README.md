<!-- SidekickDB: plain-text header in place of upstream's logo, badges and links. -->

# @sidekickdb/components

Part of [SidekickDB](https://github.com/SidekickDB/sidekick), an independent continuation of the Apache-2.0 InstantDB code. It is not affiliated with or endorsed by Instant.

# SidekickDB Component Library

## Using the Explorer component

The package needs React 19 (`react` and `react-dom` `^19.0.0`).

```tsx
import { Explorer, Toaster } from '@sidekickdb/components';

// Render this only for your signed-in admins, with the app ID and admin
// token your server sends them.
export function DataExplorer({
  appId,
  adminToken,
}: {
  appId: string;
  adminToken: string;
}) {
  return (
    <div style={{ height: '100vh' }}>
      <Explorer
        className="h-full"
        darkMode={false}
        // URL of your SidekickDB server. Required: there is no default.
        apiURI={import.meta.env.VITE_SIDEKICK_API_URI}
        appId={appId}
        adminToken={adminToken}
      />
      <Toaster position="top-right" />
    </div>
  );
}
```

With the admin token the Explorer can read and change all of the app's data and schema, and anyone who can load your page's code can read a token in it. Don't put the admin token in a build-time variable such as `VITE_SIDEKICK_ADMIN_TOKEN`, which ends up in your public JavaScript. Put the Explorer behind your app's own sign-in, and have your server send the token only to signed-in admins.

The docs page has the details: https://sidekickdb.co/docs/explorer-component

## Styles

The Explorer renders inside a shadow root, with the package's stylesheet in it. That stylesheet (Tailwind and Solid Glass) sets the page background, text colour and theme colour variables, so outside a shadow root it would restyle the host page. Shadow DOM is the supported way to embed the Explorer, and it needs no Tailwind or other setup in the host app.

- The stylesheet is loaded with a dynamic import when the Explorer first mounts, so it is a chunk of its own in the host's bundle.
- Popups (dialogs, menus, tooltips) render in the same shadow root.
- The package ships no fonts. The Explorer uses `Geist Variable` and `Geist Mono Variable` when the host page loads them (for example from `@fontsource-variable/geist` and `@fontsource-variable/geist-mono`), and system fonts otherwise.
- `@sidekickdb/components/style.css` is the same stylesheet as a file. It restyles the whole page it is loaded on, so it is not for the Explorer.

The package's other exports, such as its form controls, are what SidekickDB's own site uses. They are not documented for other apps.

## Monaco

The Explorer's code editors use `@monaco-editor/react`, which loads Monaco from `cdn.jsdelivr.net` by default when the first editor opens. To serve Monaco from your own site, copy the `min/vs` folder of `monaco-editor` 0.55.1 (the version the default loads; keep it at that version) and pass the folder's URL:

```sh
npm install monaco-editor@0.55.1
mkdir -p public/monaco
cp -R node_modules/monaco-editor/min/vs public/monaco/
```

```tsx
<Explorer
  apiURI={import.meta.env.VITE_SIDEKICK_API_URI}
  appId={appId}
  adminToken={adminToken}
  monacoPath="/monaco/vs"
/>
```

`monacoPath` is a folder URL, full or a path on your site (a query or hash is dropped), and must be an `http:` or `https:` URL once resolved against the page: the Explorer logs any other value and ignores it. It sets the `vs` path of `@monaco-editor/react`'s `loader`, which is shared by the whole page: Monaco loads once, from the path set when the first editor opens, so give every Explorer on a page the same value. Without `monacoPath` the Explorer leaves the loader alone, so an app that configures it itself keeps its configuration. An app that passes its own Monaco to the loader (`loader.config({ monaco })`) must not pass `monacoPath`: it makes the loader drop that instance.

# Development

These notes are for working on the package in the [SidekickDB repository](https://github.com/SidekickDB/sidekick) (`client/packages/components`).

Running the Vite Demo
`pnpm run dev:demo`

Runs on port 5173. `/` shows two Explorers (light and dark) against a server on `localhost:8888`. `/harness.html?dom=shadow&theme=dark` (or `dom=light`, `theme=light`) shows the components on the package's stylesheet without a server, and `/harness.html?parts=explorer` the Explorer's link search and row tooltip.

## Environment Variables

Create a `.env` file in client/packages/components/.env

This is for the demo on your own machine only. Vite puts `VITE_` variables into the page's JavaScript, so a page built this way gives the admin token to everyone who can load it. Never deploy it.

```
VITE_SIDEKICK_APP_ID=<your app id>
VITE_SIDEKICK_ADMIN_TOKEN=<your admin token>
```

# Build System Notes

This package only uses Vite as the build system (`vite.config.ts`).
It builds to both esm modules and cjs, one file per module, with `dist/style.css` as a separate entry.
The stylesheet goes through Tailwind's Vite plugin and then `shadow-host.mjs`, a PostCSS plugin that makes Solid Glass's `:root`, `html` and `body` rules and Tailwind's `@property` fallbacks apply inside a shadow root.
`StyleMe` (the shadow DOM wrapper) imports the same stylesheet with `?inline` as a string and puts it in a style tag at the root of the shadow DOM.

Tried to use tshy, but there was no good story for bundling the css.
