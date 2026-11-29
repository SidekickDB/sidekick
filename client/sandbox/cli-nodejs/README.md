<!-- SidekickDB: no upstream logo; the app lives on the local backend; questions go to this repository's issues. -->
<p align="center">
  <h1 align="center">sandbox/cli-nodejs</h1>
</p>

This is sandbox app to play with [@sidekickdb/cli](../../packages/cli/).

# Development

First, let's set up your environment. Create a SidekickDB app on your local backend, and fill out the token info in your `.env` file.

```bash
cp .env.example .env
# fill in the variables in .env
```

Now start the local server to build/watch package changes

```bash
# From the client root
make dev
```

Now you can run and test the cli tool!

<!-- SidekickDB: there is no hosted server; name the one to pull from. -->

```bash
# Pull the schema and permissions from an app on another SidekickDB server
# (set SIDEKICK_CLI_API_URI to that server and SIDEKICK_APP_ID to its app ID,
# in the shell or in .env)
pnpm exec sidekick-cli pull

# Pull the schema and permissions from your app on the local backend
SIDEKICK_CLI_DEV=1 pnpm exec sidekick-cli pull
```

# Questions?

If you have any questions, open an issue on [GitHub](https://github.com/SidekickDB/sidekick/issues).
