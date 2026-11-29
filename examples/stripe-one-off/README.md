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
dashboard through `SIDEKICK_CLI_DASH_URI`; set both first. The SidekickDB SDKs
also need the server's URL: add `apiURI: '<your server URL>'` to the `init`
calls in `src/lib/db.ts` and `src/lib/adminDb.ts`, which do not pass it yet.

```bash
pnpm install
cp .env.example .env.local  # Add your keys
npx @sidekickdb/cli push schema
npx @sidekickdb/cli push perms
npx tsx scripts/seed-wallpapers.ts  # Populate initial wallpapers
pnpm dev
```

## Scripts

```bash
pnpm dev                        # Start dev server
npx @sidekickdb/cli push schema     # Push schema changes
npx @sidekickdb/cli push perms      # Push permission changes
```
