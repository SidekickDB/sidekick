<!-- SidekickDB: no upstream logo; questions go to this repository's issues. -->
<p align="center">
  <h1 align="center">sandbox/cli-nodejs</h1>
</p>

This is sandbox app to play with [@sidekickdb/cli](../../packages/cli/).

# Development

First, let's set up your environment. Create an Instant app, either on your local backend or prod, and fill out the token info in your `.env` file.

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

```bash
# Pull the schema and permissions from your Instant app in prod
pnpm exec sidekick-cli pull

# Push the schema and permissions to your Instant app on the local backend
SIDEKICK_CLI_DEV=1 pnpm exec sidekick-cli pull
```

# Questions?

If you have any questions, open an issue on [GitHub](https://github.com/SidekickDB/sidekick/issues).
