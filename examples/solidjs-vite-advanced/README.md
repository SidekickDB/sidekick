## Usage

Those templates dependencies are maintained via [pnpm](https://pnpm.io) via `pnpm up -Lri`.

This is the reason you see a `pnpm-lock.yaml`. That being said, any package manager will work. This file can be safely be removed once you clone a template.

```bash
$ npm install # or pnpm install or yarn install
```

<!-- SidekickDB: there is no hosted server to fall back to. -->

Copy `.env.example` to `.env.local` and fill it in: `VITE_SIDEKICK_APP_ID` is
your app's ID, `VITE_SIDEKICK_API_URI` your SidekickDB server's URL (for
example `http://localhost:8888` for a local server) and `SIDEKICK_APP_ADMIN_TOKEN`
its admin token, which only the CLI reads. Then push the schema and
permissions; the SidekickDB CLI finds your server through
`SIDEKICK_CLI_API_URI` and your dashboard through `SIDEKICK_CLI_DASH_URI`:

```bash
$ npx @sidekickdb/cli push
```

The app signs you in with a magic code sent by email. Without an email
provider configured, the server writes that email, code included, to its log.

### Learn more on the [Solid Website](https://solidjs.com) and come chat with us on our [Discord](https://discord.com/invite/solidjs)

## Available Scripts

In the project directory, you can run:

### `npm run dev` or `npm start`

Runs the app in the development mode.<br>
Open [http://localhost:5173](http://localhost:5173) to view it in the browser.

The page will reload if you make edits.<br>

### `npm run build`

Builds the app for production to the `dist` folder.<br>
It correctly bundles Solid in production mode and optimizes the build for the best performance.

The build is minified and the filenames include the hashes.<br>
Your app is ready to be deployed!

## Deployment

You can deploy the `dist` folder to any static host provider (netlify, surge, now, etc.)

## This project was created with the [Solid CLI](https://github.com/solidjs-community/solid-cli)
