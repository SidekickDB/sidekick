<!-- SidekickDB: no upstream logo; questions go to this repository's issues. -->
<p align="center">
  <h1 align="center">sandbox/vue-vite</h1>
</p>

This is a sandbox app to play with [@sidekickdb/vue](../../packages/vue/).

# Development

Make sure you have a local backend running on port 8888. Then:

```bash
pnpm install
pnpm dev
```

Load [localhost:5173](http://localhost:5173) and the app will automatically create an ephemeral app against your local backend. No `.env` setup needed.

Routes:

- `/` — todo CRUD
- `/auth` — SignedIn / SignedOut component test
- `/cursors` — Cursors component test

# Questions?

If you have any questions, open an issue on [GitHub](https://github.com/SidekickDB/sidekick/issues).
