# Vercel AI SDK App Builder

A simple single-shot app builder that takes one prompt and creates a single-page app.

## Features

- Stream AI-generated code to the browser via SidekickDB streams
- Render generated code in a sandboxed iframe preview
- Persist chat history in SidekickDB with guest auth
- Provision ephemeral SidekickDB apps for preview execution

## Setup

<!-- SidekickDB: there is no hosted server to fall back to. -->

The SidekickDB CLI finds your server through `SIDEKICK_CLI_API_URI` and your
dashboard through `SIDEKICK_CLI_DASH_URI`; set both before `push`. The app
finds the server through `NEXT_PUBLIC_SIDEKICK_API_URI` in `.env.local`: set
it to the same URL as `SIDEKICK_CLI_API_URI`, together with the variables
below.

```bash
pnpm install
cp .env.example .env.local  # Fill in the variables below
npx @sidekickdb/cli push
pnpm dev
```

## Environment variables

| Variable                       | Required | Description                                                      |
| ------------------------------ | -------- | ---------------------------------------------------------------- |
| `NEXT_PUBLIC_SIDEKICK_APP_ID`  | yes      | SidekickDB app ID for chat history + guest auth                  |
| `SIDEKICK_APP_ADMIN_TOKEN`     | yes      | SidekickDB admin token for server-side operations                |
| `NEXT_PUBLIC_SIDEKICK_API_URI` | yes      | URL of your SidekickDB server, e.g. `http://localhost:8888`      |
| `OPENAI_API_KEY`               | yes*     | OpenAI API key, required unless `AI_MODEL` is a `claude-…` model |
| `ANTHROPIC_API_KEY`            | yes*     | Anthropic API key, required with `AI_MODEL=claude-…`             |
| `AI_MODEL`                     | no       | Model ID, defaults to `gpt-5-codex`                              |

\* Set the key of the model's provider: `OPENAI_API_KEY` for the default
`gpt-5-codex`, or `AI_MODEL=claude-…` together with `ANTHROPIC_API_KEY`. Without
it the chat route answers with an error that names the missing key.

## Scripts

```bash
pnpm dev        # Start dev server
pnpm build      # Production build
pnpm start      # Start production server
pnpm lint       # Run linter
pnpm typecheck  # Type-check without emitting
```

## Deploying to production

In production, the generated apps will run on a unique subdomain. Make sure you have a wildcard cert for your domain (on Vercel, use the DNS option to validate your domain).
