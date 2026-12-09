---
nextjs:
  metadata:
    title: 'Explorer Component'
    description: 'Use the Explorer Component in your own apps'
---

The explorer page from the SidekickDB Dashboard is available as an installable React component that you can use in your own apps. This is especially useful if you're building **a platform or app builder** powered by SidekickDB.

## Installation

The component is in the `@sidekickdb/components` package. It needs React 19 (`react` and `react-dom` `^19.0.0`).

```shell
npm install @sidekickdb/components
```

## Usage

```tsx
import { Explorer, Toaster } from '@sidekickdb/components';

// Render this only for your signed-in admins, with the app ID and admin
// token your server sends them.
function DataExplorer({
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
        apiURI="__API_URI__"
        appId={appId}
        adminToken={adminToken}
      />
      <Toaster position="top-right" />
    </div>
  );
}
```

- `apiURI` is your SidekickDB server's URL. It is required. The Explorer connects to the server's WebSocket at the address it derives from `apiURI`; pass `websocketURI` to use another one.
- `appId` and `adminToken` are the app's ID and admin token. With the admin token the Explorer can read and change all of the app's data and schema.
- `darkMode` switches the Explorer to its dark theme. It defaults to `false`, and the Explorer does not follow your page's theme on its own: pass your page's setting.
- `className="h-full"` makes the Explorer fill the height of the element you put it in. The class is applied inside the shadow root (see below), so only classes from the Explorer's own stylesheet, like `h-full`, take effect.
- `Toaster` shows the Explorer's notifications. Render it once on the page.

{% callout type="warning" %}
Anyone who can load your page's code can read a token in it. Don't put the admin token in a build-time variable such as `VITE_SIDEKICK_ADMIN_TOKEN`, which ends up in your public JavaScript. Put the Explorer behind your app's own sign-in, and have your server send the token only to signed-in admins.
{% /callout %}

{% callout %}
The component accepts `explorerState` and `setExplorerState` props for manual control over the state of the Explorer.
{% /callout %}

## Styles and shadow DOM

The Explorer renders inside a [shadow root](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM) and carries its own stylesheet there. The stylesheet sets the page background, text colour and theme colour variables, so outside a shadow root it would restyle your page. Inside the shadow root it applies only to the Explorer, and your page's style rules do not match the Explorer's elements. This is the supported way to embed it, and you don't need Tailwind or any setup for it.

- The stylesheet is loaded with a dynamic import when the Explorer first mounts, so your bundler puts it in a chunk of its own. The Explorer shows up once it has loaded.
- Dialogs, menus, tooltips and other popups render inside the same shadow root, with the Explorer's styles and theme.
- Don't import `@sidekickdb/components/style.css` into your page for the Explorer. It is the same stylesheet, and it would restyle the whole page.

### Fonts

The Explorer uses the Geist font when your page loads it, and the system fonts otherwise. It looks for the font families `Geist Variable` and `Geist Mono Variable`, which the Fontsource packages provide:

```shell
npm install @fontsource-variable/geist @fontsource-variable/geist-mono
```

```tsx
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
```

The fonts have to be loaded by your page: the package does not include them.

## Code editor

The Explorer's code editors use [Monaco](https://microsoft.github.io/monaco-editor/). By default they load it from `cdn.jsdelivr.net` when the first editor opens.

To serve Monaco yourself, copy the `min/vs` folder of `monaco-editor` 0.55.1, the version the default loads, to your static files and pass the folder's URL as `monacoPath`. Keep `monaco-editor` at that version:

```shell
npm install monaco-editor@0.55.1
mkdir -p public/monaco
cp -R node_modules/monaco-editor/min/vs public/monaco/
```

```tsx
<Explorer
  apiURI="__API_URI__"
  appId={appId}
  adminToken={adminToken}
  monacoPath="/monaco/vs"
/>
```

`monacoPath` is the URL of the folder, either a full URL or a path on your site; a query or hash in it is dropped. Once resolved against your page it must be an `http:` or `https:` URL: the Explorer logs any other value and ignores it. Monaco is loaded once per page, from the path that is set when the first editor on the page opens, so give every Explorer on a page the same `monacoPath`. If your app configures the `loader` of `@monaco-editor/react` itself, leave `monacoPath` out and the Explorer uses your configuration. This matters most if you pass your own Monaco to the loader (`loader.config({ monaco })`): `monacoPath` makes the loader drop it.
