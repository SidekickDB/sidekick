# Wallpaper Store

A reference implementation for adding Stripe payments to SidekickDB apps.

Buy-once digital product with token-based access control — no user accounts required.

## Features

- Stripe Checkout integration
- Webhook-based purchase creation
- Field-level permissions for protected content
- Email-based purchase recovery via magic codes

## Docs

- `stripe-strategy.md` — The payment pattern explained
- `tutorial.md` — Step-by-step implementation guide
- `purchase.md` — How the purchase flow works

## Setup

<!-- SidekickDB: there is no hosted server to fall back to. -->

The SidekickDB CLI finds your server through `SIDEKICK_CLI_API_URI` and your
dashboard through `SIDEKICK_CLI_DASH_URI`; set both first. The app finds the
server through `NEXT_PUBLIC_SIDEKICK_API_URI` in `.env.local`: set it to the
same URL as `SIDEKICK_CLI_API_URI`. The scripts read `.env.local` through
Node's `--env-file`, which needs Node 20.6 or later.

```bash
pnpm install
cp .env.example .env.local  # Add your keys
npx @sidekickdb/cli push schema
npx @sidekickdb/cli push perms
npx tsx --env-file=.env.local scripts/seed-wallpapers.ts  # Populate initial wallpapers
pnpm dev
```

## Scripts

```bash
pnpm dev                        # Start dev server
npx @sidekickdb/cli push schema     # Push schema changes
npx @sidekickdb/cli push perms      # Push permission changes
```
