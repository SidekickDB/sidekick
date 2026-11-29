---
nextjs:
  metadata:
    title: 'Devtool'
    description: 'Use the SidekickDB devtool to inspect your app in development.'
---

When you load your app on `localhost` with `dashURI` set (see [Self-hosted dashboards](#self-hosted-dashboards)), you'll notice a little devtool icon show up. The icon is still Instant's logo:

{% screenshot src="/img/docs/devtool-pointer.jpg" /%}

This is your handy `devtool` shortcut. Once you click it, you'll see a widget that lets you make changes to your app.

Use the `Explorer` to change up your data and schema:

{% screenshot src="/img/docs/devtool-explorer.png" /%}

Or the `Sandbox` to try out different queries and transactions:

{% screenshot src="/img/docs/devtool-sandbox.png" /%}

## Changing Positions

You can choose where to position your devtool as well. Pass in the `devtool` configuration in `init`:

```typescript
import { init } from '@sidekickdb/react';

import schema from '../sidekick.schema.ts';

const db = init({
  apiURI: '__API_URI__',
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  schema,
  devtool: {
    dashURI: '__DASH_URI__',
    position: 'bottom-right',
  },
});
```

You can set it to `bottom-left`, `top-left`, `top-right`, or `bottom-right`.

## Custom Hosts

By default, the devtool only shows up on `localhost` (and only with `dashURI` set). But you can decide which hosts to show it on too. Pass in the `allowedHosts` option:

```typescript
import { init } from '@sidekickdb/react';

import schema from '../sidekick.schema.ts';

const db = init({
  apiURI: '__API_URI__',
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  schema,
  devtool: {
    dashURI: '__DASH_URI__',
    allowedHosts: ['localhost', 'site.local'],
  },
});
```

The list replaces the default, so keep `localhost` in it if you still want the devtool there.

## Self-hosted dashboards

SidekickDB has no default dashboard, so the devtool is shown only when
`dashURI` is set. Set it to your deployment's dashboard URL:

```typescript
import { init } from '@sidekickdb/react';

import schema from '../sidekick.schema.ts';

const db = init({
  apiURI: '__API_URI__',
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  schema,
  devtool: {
    dashURI: '__DASH_URI__',
  },
});
```

The devtool will use your self-hosted dashboard for authentication and app
management. You sign in to your dashboard inside the devtool.

## Disabling the devtool

If you would like to hide the devtool completely, you can add `devtool: false` in `init`:

```typescript
import { init } from '@sidekickdb/react';

import schema from '../sidekick.schema.ts';

const db = init({
  apiURI: '__API_URI__',
  appId: process.env.NEXT_PUBLIC_SIDEKICK_APP_ID!,
  schema,
  devtool: false,
});
```

## Shortcuts

To quickly toggle the window, you can use the shortcut `ctrl` + `shift` + `0` (zero).
