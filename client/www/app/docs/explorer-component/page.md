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

function App() {
  return (
    <div style={{ height: '100vh' }}>
      <Explorer
        className="h-full"
        darkMode={false}
        apiURI="__API_URI__"
        appId={import.meta.env.VITE_SIDEKICK_APP_ID}
        adminToken={import.meta.env.VITE_SIDEKICK_ADMIN_TOKEN}
      />
      <Toaster position="top-right" />
    </div>
  );
}
```

- `apiURI` is your SidekickDB server's URL. It is required. The Explorer connects to the server's WebSocket at the address it derives from `apiURI`; pass `websocketURI` to use another one.
- `appId` and `adminToken` are the app's ID and admin token. The Explorer can read and change all of the app's data and schema, so only show it to people who may do that.
- `darkMode` switches the Explorer to its dark theme. It defaults to `false`, and the Explorer does not follow your page's theme on its own: pass your page's setting.
- `className="h-full"` makes the Explorer fill the height of the element you put it in. The class is applied inside the shadow root (see below), so only classes from the Explorer's own stylesheet, like `h-full`, take effect.
- `Toaster` shows the Explorer's notifications. Render it once on the page.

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

To serve Monaco yourself, copy the `min/vs` folder of the `monaco-editor` package to your static files and pass its URL as `monacoPath`:

```shell
npm install monaco-editor
mkdir -p public/monaco
cp -R node_modules/monaco-editor/min/vs public/monaco/
```

```tsx
<Explorer
  apiURI="__API_URI__"
  appId={import.meta.env.VITE_SIDEKICK_APP_ID}
  adminToken={import.meta.env.VITE_SIDEKICK_ADMIN_TOKEN}
  monacoPath="/monaco/vs"
/>
```

`monacoPath` takes a full URL or a path on your site. Monaco is loaded once per page, from the path that is set when the first editor on the page opens, so give every Explorer on a page the same `monacoPath`. If your app configures the `loader` of `@monaco-editor/react` itself, leave `monacoPath` out and the Explorer uses your configuration.
