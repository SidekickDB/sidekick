<!-- SidekickDB: plain-text header in place of upstream's logo. -->

# SidekickDB server

This houses SidekickDB's backend. Let’s get you started!

# Development

## Docker Compose

The easiest way to get started is to run `make docker-compose`. That command will use docker compose to set up a new postgres database and start the server. The SidekickDB server will be available at http://localhost:8888 and you can connect to nrepl on port `6005`.

## Without Docker Compose

If you want to run SidekickDB locally, first install dependencies:

1. Install Java 26 for [mac](https://docs.aws.amazon.com/corretto/latest/corretto-26-ug/macos-install.html), [linux](https://docs.aws.amazon.com/corretto/latest/corretto-26-ug/generic-linux-install.html), or [windows](https://docs.aws.amazon.com/corretto/latest/corretto-26-ug/windows-install.html).

2. Install Clojure [https://clojure.org/guides/install_clojure](https://clojure.org/guides/install_clojure).

3. Install golang-migrate [https://github.com/golang-migrate/migrate/tree/master/cmd/migrate#installation](https://github.com/golang-migrate/migrate/tree/master/cmd/migrate#installation).

Create a new postgres database called `sidekick`:

```sh
createdb sidekick
```

Ensure your `postgresql.conf` has logical replication enabled:

```conf
wal_level = logical
```

Install [`pg_hint_plan`](https://github.com/ossc-db/pg_hint_plan/blob/master/docs/installation.md)

On a mac using postgres.app, it looks something like this:

```sh
# In a temporary directory
git clone https://github.com/ossc-db/pg_hint_plan.git
cd pg_hint_plan
git checkout PG16
make USE_PGXS=1 PG_CONFIG=/Applications/Postgres.app/Contents/Versions/16/bin/pg_config install DESTDIR=$HOME/postgres_extensions
sudo cp $HOME/postgres_extensions/Applications/Postgres.app/Contents/Versions/16/lib/postgresql/pg_hint_plan.dylib /usr/local/lib/
```

Ensure your `postgresql.conf` can find pg_hint_plan and has pg_hint_plan enabled:

```conf
dynamic_library_path = '/usr/local/lib:$libdir'
shared_preload_libraries = 'pg_stat_statements,pg_hint_plan'
```

Run the migrations to initialize the database:

```sh
make dev-up
```

Bootstrap a config file (this creates a few dummy secrets for working locally):

```sh
make bootstrap-oss
```

And start the server:

```sh
make dev
```

The SidekickDB server will run at [localhost:8888](http://localhost:8888) and you can connect to nrepl on port 6005.

To run tests:

```sh
make compile-java
make test
```

# Setting up local https and SSE

There are two options for local https.

Use undertow if you don't want any other dependencies and you're not testing SSE or multiple hazelcast instances.

Use caddy if you want to test SSE locally (without hitting connection limits) or want to test with multiple local SidekickDB server instances.

## caddy

Add to `/etc/hosts`:

```
127.0.0.1   dev.sidekick.localhost
```

Run `sudo caddy trust` to allow caddy to add its cert to your keychain.

Run `caddy run --config Caddyfile.dev`

In `src/sidekick/config.clj`, change `server-origin` to

```
https://dev.sidekick.localhost:9888
```

In `client/www/lib/config.ts`, change `localPort` to `'9888'`, `http://localhost` to `https://dev.sidekick.localhost`, and `ws://localhost` to `wss://dev.sidekick.localhost`;

To run multiple SidekickDB server instances, do `PORT=8887 NREPL_PORT=6004 make dev`. If you need another, do `PORT=8886 NREPL_PORT=6003 make dev`. If you need more, you'll have to modify the Caddyfile.dev.

## undertow

Add to `/etc/hosts`:

```
127.0.0.1   dev.sidekick.localhost
```

Run `./scripts/install_dev_certs.sh`

- When asked for password, type `changeit` (couple of times)
- If asked for override, type `yes`
- Type your macOS password if asked in a popup

After that, certs from `dev-resources/certs` will be picked up by server automatically.

In `src/sidekick/config.clj`, change `server-origin` to

```
https://dev.sidekick.localhost:8889
```

Server https address is https://dev.sidekick.localhost:8889

# Config

If you want to make any changes to your configuration, update the `resources/config/override.edn` file that was created when you ran `make docker-compose` or `make bootstrap-oss`. `src/sidekick/config_edn.clj` has a spec that describes the data for the file. Without `override.edn` the server stops at start and asks you to run `make bootstrap-oss`.

# Billing

Billing through Stripe is off unless the server's environment has all four of these:

| Variable | Value |
|---|---|
| `SIDEKICK_STRIPE_SECRET_KEY` | A secret or restricted key of your Stripe account (`sk_test_...`, `sk_live_...`, `rk_test_...` or `rk_live_...`). The key decides whether Stripe runs in test or live mode. |
| `SIDEKICK_STRIPE_WEBHOOK_SECRET` | The signing secret of the webhook endpoint below (`whsec_...`). |
| `SIDEKICK_STRIPE_PRO_PRICE_ID` | The id of a recurring monthly price for the Pro plan, charged per app (`price_...`). |
| `SIDEKICK_STRIPE_STARTUP_PRICE_ID` | The id of a recurring monthly price for the Startup plan, charged per organisation (`price_...`). |

The files in `self-hosting/` do not pass these variables to the server. Add them with a Compose override file (a second `-f`, or a second `-c` for `docker stack deploy`) or in your deployment's own configuration.

- **None set.** No Stripe call is made. An app's owner activates the included Pro plan and an organisation's member the included Startup plan, for free. `POST /hooks/stripe` answers 404.
- **Some set.** The server stops at start and names the missing variables. It also stops when a value does not look like what it should be. It makes no call to Stripe at start.
- **All set.** Apps and organisations start on Free and upgrade through Stripe Checkout. Included plans can no longer be activated.

In your Stripe account:

1. Start in test mode, with a test-mode key and test-mode prices.
2. Create two products with one recurring monthly price each, and use the price ids above.
3. Enable the customer portal. The dashboard opens it for cancelling, changing the payment method and invoices.
4. Add a webhook endpoint `<SIDEKICK_BACKEND_URL>/hooks/stripe` with the events `checkout.session.completed`, `customer.subscription.deleted` and `customer.updated`, and use its signing secret above.

The server writes a log line for each new subscription, cancellation and balance change. When `SIDEKICK_SUPERUSER_EMAIL` and `SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL` are both set it also mails the superuser.

An included plan that was activated while billing was off stays as it is when billing is switched on: the app or organisation keeps the plan for free, and Checkout refuses it because it counts as subscribed. To end one, remove its row and restart the server (it caches apps). The app or organisation is then on Free:

```sql
-- an app
UPDATE apps SET subscription_id = NULL WHERE id = '<app id>';
DELETE FROM sidekick_subscriptions WHERE app_id = '<app id>' AND source = 'self-hosted';

-- an organisation
UPDATE orgs SET subscription_id = NULL WHERE id = '<org id>';
DELETE FROM sidekick_subscriptions WHERE org_id = '<org id>' AND source = 'self-hosted';
```

# Questions?

If you have any questions, open an issue at [github.com/SidekickDB/sidekick](https://github.com/SidekickDB/sidekick/issues).
