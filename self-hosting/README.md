<!-- SidekickDB: title and docs link point at this repository, not at instantdb.com. -->

# Self-hosting SidekickDB

The self-hosting guides are in this repository: [overview](../client/www/app/docs/self-hosting/page.md), [VPS](../client/www/app/docs/self-hosting/vps/page.md), [AWS](../client/www/app/docs/self-hosting/aws/page.md) and [migrating](../client/www/app/docs/self-hosting/migrate/page.md). Where a guide and this file disagree, this file is right for SidekickDB.

See [UPGRADE_DB.md](UPGRADE_DB.md) for instructions on upgrading existing backends from postgres 16 to 17.

<!-- SidekickDB: backup and restore guide, see BACKUP.md. -->

## Backup and restore

Nothing in the stack backs itself up. [BACKUP.md](BACKUP.md) lists what holds
state (Postgres, the storage volume, the server's `override.edn` and `.env`),
and has a backup script with a cron example and the steps to restore it on a
fresh stack. The on-demand app backups in the dashboard are no substitute: each
covers one app and is stored in the same storage service.

## Variable names

Settings are named `SIDEKICK_*`, for example `SIDEKICK_BACKEND_URL`, and the
config file's overrides `SIDEKICK_CONFIG_*`. The server, the dashboard and the
files here read only these names. Variables without the prefix
(`POSTGRES_PASSWORD`, `STORAGE_*`, `S3_*`, `JAVA_OPTS` and the others) keep
their names.

## Required secrets

`docker-compose.yml`, `docker-compose.with-caddy.yml` and `swarm.yml` have no
default credentials. They refuse to start, naming the missing variable, until
these are set in `.env` (or in the environment for `swarm.yml`):

| Variable | Used for | Generate with |
|---|---|---|
| `POSTGRES_PASSWORD` | Postgres superuser, and the server's `DATABASE_URL` | `openssl rand -hex 32` |
| `STORAGE_ACCESS_KEY` | RustFS access key, and the server's S3 access key ID | `openssl rand -hex 16` |
| `STORAGE_SECRET_KEY` | RustFS secret key, and the server's S3 secret key | `openssl rand -hex 32` |

```sh
cp .env.example .env
echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)" >> .env
echo "STORAGE_ACCESS_KEY=$(openssl rand -hex 16)" >> .env
echo "STORAGE_SECRET_KEY=$(openssl rand -hex 32)" >> .env
```

Generate them once and keep them. Postgres stores the first password it starts
with in its volume, so changing `POSTGRES_PASSWORD` later locks the server out.
RustFS (1.0.6) reads the storage keys from the environment each time it
starts: a storage volume created with other keys worked with new ones in a
test, as long as RustFS and the server get the same values.
Hex values are safe inside `DATABASE_URL`; a password you choose yourself must
not contain URL characters such as `@ : / ?`. When using AWS S3, set the two
storage variables to your AWS access key ID and secret access key.

`deploy-swarm.sh` reads the same variables, plus `SSH_HOST`, `DASHBOARD_URL`,
`SERVER_URL` and `S3_PUBLIC_ENDPOINT`, from the environment and stops if one is
missing. It does not generate secrets, because a new value on every deploy
would not match the existing volumes. It passes every other variable
`swarm.yml` reads (email, S3, Postgres user and database, images and the
rest) from the environment too, and nothing else.

### The server_config secret (swarm)

`swarm.yml` also needs the Docker secret `server_config`. It is mounted as the
server's `/app/resources/config/override.edn` and holds the keys that encrypt
app secrets and sign webhooks, so every server replica must get the same file.
`docker stack deploy` refuses the stack while the secret is missing, and
`deploy-swarm.sh` stops with these commands instead of deploying. Create it
once, on the swarm manager:

```sh
mkdir -m 700 sidekick-config
docker run --rm -v "$PWD/sidekick-config:/out" ghcr.io/sidekickdb/server:latest \
  /app/start.sh generate-override-config /out/override.edn
docker secret create server_config sidekick-config/override.edn
```

Use your `SERVER_IMAGE` if you set one. Copy `sidekick-config/override.edn`
somewhere safe with your other secrets, then delete it from the manager.
Generate it once and keep it: a new file cannot decrypt what the old one
encrypted, so never regenerate or replace the secret of a running deployment.
`deploy-swarm.sh` never creates, replaces or removes it.

### Upgrading an existing deployment

- Keep the values your volumes were created with. Postgres reads
  `POSTGRES_PASSWORD` only when it initializes an empty data volume, so a
  newly generated password does not match an existing database and the server
  fails with `password authentication failed`. If you never set these
  variables, the old compose files used `pass` for Postgres and `rustfsadmin`
  for both storage keys: put those values in `.env` first so the stack starts,
  then rotate. The same message for the user `sidekick` means `.env` does not
  set `POSTGRES_USER` and `POSTGRES_DB` to the names the database was created
  with (see the next bullets).
- To rotate the Postgres password, change it in Postgres first
  (`ALTER USER ... PASSWORD ...`), then set the same value in `.env` and
  recreate the server.
- An `.env` copied from an older `.env.example` may still hold the
  placeholders `pleasegenerateapasswordhere` and `pleasegenerateauserhere`.
  They are not blank, so the compose files accept them. Replace them.
- The storage keys must be named `STORAGE_ACCESS_KEY` and
  `STORAGE_SECRET_KEY`. The old names `MINIO_ROOT_USER` and
  `MINIO_ROOT_PASSWORD` are no longer read, and an `.env` that only has them
  is refused with a message asking to rename them. See
  [Renaming the storage keys](#renaming-the-storage-keys).
- Settings are now read only under their `SIDEKICK_` names (see
  [Variable names](#variable-names)). A setting left in `.env` under its name
  from before the rename is ignored, and the compose files do not pass it to
  the server, so the server cannot warn about it. Before starting the new
  release, run this in the directory with your `.env`. It only reads the file
  and prints the names still to rename, never their values; it prints nothing
  when there are none:

  ```sh
  sed -nE 's/^[[:space:]]*(export[[:space:]]+)?(((NEXT|EXPO|NUXT|BUN)_PUBLIC_|PUBLIC_|VITE_)?INSTAN[T]_[A-Za-z0-9_]+)[[:space:]]*=.*/\2/p' .env
  ```

  Rename each one it prints by giving it the `SIDEKICK_` prefix in its place
  (keep a framework prefix such as `NEXT_PUBLIC_` in front), then run it again.
- The database objects, the defaults of the database, its user and the
  buckets, and the swarm stack name no longer use the old project's name.
  Stop every server before the new one starts, and follow
  [Renaming the database, user and buckets](#renaming-the-database-user-and-buckets).
- The defaults of the database, its user and the buckets are now `sidekick`,
  `sidekick`, `sidekick-bucket` and `sidekick-backups`. A name that `.env`
  does not set, or sets to an empty value (also `""`), takes the new default. Before
  pulling the new files, run this in the directory with your `.env`. It
  prints each of the four names that `.env` does not set to a value; it
  prints nothing when it sets all four:

  ```sh
  for v in POSTGRES_USER POSTGRES_DB S3_BUCKET S3_APP_BACKUPS_BUCKET; do grep -Eq "^$v=[\"']?[^\"'[:space:]]" .env || echo "$v"; done
  ```

  Set each one it prints to the name your deployment uses (before the rename
  the defaults were `instant`, `instant`, `instant-bucket` and
  `instant-backups`), or do the rename first. Otherwise the server fails with
  `password authentication failed for user "sidekick"`, and `createbuckets`
  stops the stack with a message pointing here when a bucket with the old
  default name exists and the configured one does not, so the server does not
  start on empty buckets.
- The server now runs in the self-hosted runtime mode by default. See
  [Runtime mode](#runtime-mode) for what changes and how to switch it off.
- The server's namespaces are `sidekick.*`: the image starts `sidekick.core`,
  and metric and log names that were `instant.*` are `sidekick.*` (for
  example `sidekick.server.active-connections`), so update any alert or
  dashboard on them. With two replicas in `swarm.yml`, stop both for this
  upgrade instead of a rolling update; see
  [Upgrading across the server namespace rename](#upgrading-across-the-server-namespace-rename).
- The server container now has a memory limit (`SERVER_MEMORY_LIMIT`, default
  `2g`) and the heap is 60% of it. Before, there was no limit and the heap
  could grow to a quarter of the host's memory. On a host with more than about
  5 GB of memory the new default is a smaller heap than you had: raise
  `SERVER_MEMORY_LIMIT` to keep it. See [Server memory](#server-memory).
- Postgres is no longer reachable from other machines. `docker-compose.yml`
  publishes port 8890 on `127.0.0.1` only, and `swarm.yml` does not publish it.
  See [Postgres port](#postgres-port) if a tool on another machine connects to
  it.
- Postgres now runs with JIT off; see [Postgres JIT](#postgres-jit). The
  setting is a flag in the container's command, so it applies when the
  Postgres container restarts with the new file: `docker compose up -d`
  recreates it because its command changed, and `docker stack deploy` (which
  `deploy-swarm.sh` runs) restarts the single Postgres replica. Either way the
  database is unavailable while Postgres restarts. The server is not
  restarted; it reconnects on its own. Nothing is written to the data volume,
  so removing the flag later turns JIT back on.

### Renaming the storage keys

`MINIO_ROOT_USER` is now `STORAGE_ACCESS_KEY`, and `MINIO_ROOT_PASSWORD` is now
`STORAGE_SECRET_KEY`. Keep the values: they are the credentials your storage
volume was created with. In the directory with your `.env`, run:

```sh
sh -c '
set -e
[ -e .env.before-storage-rename ] || cp -p .env .env.before-storage-rename
rename() {
  if grep -q "^$1=." .env && ! grep -q "^$2=." .env; then
    sed -e "/^$2=\$/d" -e "s/^$1=/$2=/" .env > .env.rename-tmp
    cat .env.rename-tmp > .env
    rm .env.rename-tmp
  fi
}
rename MINIO_ROOT_USER STORAGE_ACCESS_KEY
rename MINIO_ROOT_PASSWORD STORAGE_SECRET_KEY
'
```

It runs under `sh` whatever your shell is (zsh, bash, sh, dash). For each
pair, it renames the old line only when the old name has a value and the new
name has none, and removes an empty line for the new name first, so `.env`
ends up with one line per key. Before the first change it copies `.env` to
`.env.before-storage-rename`, and it never overwrites that copy. Running it
again changes nothing. `.env` keeps its permissions. Check the result with
`docker compose config --quiet`.

It only matches lines that start with the variable name, as `.env.example`
writes them. A line written as `export MINIO_ROOT_USER=...` or with leading
spaces is not renamed; edit such lines by hand.

The compose files used to fall back to the old names with a nested default,
`${STORAGE_ACCESS_KEY:-${MINIO_ROOT_USER:?...}}`. Compose 2.38 evaluates the
inner `:?` even when `STORAGE_ACCESS_KEY` is set, so those files did not start
on it at all. Each key is now read with a plain `${STORAGE_ACCESS_KEY:?...}`.

### Renaming the database, user and buckets

The server's tables, indexes, constraints, enum type and Postgres settings
were named `instant_*` and `instant.*`. The migration
`127_sidekick_names` renames them to `sidekick_*` and `sidekick.*` in place
when the new server starts: every row stays, nothing is copied or dropped.
The defaults of the database, its user and the two buckets changed too, from
`instant`, `instant`, `instant-bucket` and `instant-backups` to `sidekick`,
`sidekick`, `sidekick-bucket` and `sidekick-backups`. A deployment created
before keeps the old ones only where its `.env` sets them; check with the
command in [Upgrading an existing deployment](#upgrading-an-existing-deployment),
then rename them with the steps below or keep the old names in `.env`.

The migration is a plain rename. A server of the old release cannot work on
the renamed tables, so no server of the old release may run while or after
the new one starts: stop every server first. With `swarm.yml`, that means
every replica (see [Swarm](#swarm-stack-name-and-volumes) below).

Run these in the directory with your compose files and `.env`, with the
user, database and bucket names as your `.env` has them (the defaults below).
If you use `docker-compose.with-caddy.yml` or a project name, add the same
`-f` and `-p` options to every `docker compose` command. Stop at the first
command that fails.

The server and the dashboard are down from step 2 to step 6. Most of that
time is step 4, which copies every stored file, so it grows with the size of
the storage volume; the database steps take seconds.

1. Back up: run `backup.sh` from [BACKUP.md](BACKUP.md). It restarts the
   server when it is done.
2. Stop the dashboard and the server. Postgres and storage keep running.

   ```sh
   docker compose stop www server
   ```

3. Rename the database and its user. Postgres cannot rename the user it is
   connected as, so the first command creates a temporary superuser,
   `sidekick_rename` (it has no password, so it can only connect from inside
   the container), the second renames the database and the user, and the
   third removes the temporary user.

   ```sh
   docker compose exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' <<'SQL'
   select 'create role sidekick_rename login superuser' where not exists (select from pg_roles where rolname = 'sidekick_rename') \gexec
   SQL
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U sidekick_rename -d postgres <<'SQL'
   select 'alter database instant rename to sidekick' where exists (select from pg_database where datname = 'instant') \gexec
   select 'alter role instant rename to sidekick' where exists (select from pg_roles where rolname = 'instant') \gexec
   select case when rolpassword like 'SCRAM-SHA-256$%' then 'password kept' else 'set the password again' end from pg_authid where rolname = 'sidekick';
   SQL
   docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U sidekick -d sidekick -c 'drop role sidekick_rename'
   ```

   The second command prints `password kept`: a renamed user keeps a
   SCRAM password, the kind Postgres 14 and later store. If it prints
   `set the password again` (an MD5 password, which a rename clears), run
   `docker compose exec postgres psql -U sidekick_rename -d postgres -c '\password sidekick'`
   before the third command and type the `POSTGRES_PASSWORD` value from
   `.env`; `\password` sends the password hashed, so it never appears in a
   log.

   Each command skips what is already done, so after an interruption run
   them again from the first:
   - The first says `role "instant" does not exist`: the user is already
     renamed. Go on with the second.
   - The second says `role "sidekick_rename" does not exist`: the third
     already ran, and the rename is done.
   - The Postgres container was recreated with the new names in `.env`
     before this step: run the first command with `-U instant` in place of
     `-U "$POSTGRES_USER"`.

   Run `alter database` while the server is stopped: Postgres refuses it
   while anything is connected to the database. When you stop halfway, check
   that the temporary user is gone; this prints nothing when it is, and the
   third command removes it:

   ```sh
   docker compose exec -T postgres sh -c 'psql -X -tA -U "$POSTGRES_USER" -d postgres' <<'SQL'
   select rolname from pg_roles where rolname = 'sidekick_rename';
   SQL
   ```

   To undo step 3 alone (before step 5), run the same three commands with
   the names swapped: the temporary user created as `-U sidekick`, then
   `alter database sidekick rename to instant` and
   `alter role sidekick rename to instant`, then the temporary user dropped
   as `-U instant -d instant`.
4. Copy the files to the new buckets. Buckets cannot be renamed, so each one
   is copied with `rc object copy`, which keeps each file's content type and
   tags (the server tags app backups `expire=true` for the lifecycle rule).
   `rc diff` then lists each file with `=` and stops the command when the two
   buckets differ. The old buckets are kept. Running it again copies again.
   A copied file gets a new modification time, so the 32 days after which
   the lifecycle rule removes an app backup start again from the copy.

   ```sh
   docker compose run --rm --no-deps -T --entrypoint /bin/sh createbuckets -c '
   set -e
   rc alias set local http://storage:9000 "$ACCESS_KEY" "$SECRET_KEY"
   for b in bucket backups; do
     rc bucket create --ignore-existing "local/sidekick-$b"
     rc object copy -r "local/instant-$b/" "local/sidekick-$b/"
     rc diff -r "local/instant-$b" "local/sidekick-$b"
   done'
   ```

   With an external S3 store (`S3_ENDPOINT` set), copy the buckets with that
   store's own tools, or keep their names in `.env`.
5. In `.env`, set the new names (or delete the four lines, the defaults are
   the same):

   ```
   POSTGRES_USER=sidekick
   POSTGRES_DB=sidekick
   S3_BUCKET=sidekick-bucket
   S3_APP_BACKUPS_BUCKET=sidekick-backups
   ```

6. Get the new compose files and images, and start the stack. Compose
   recreates the Postgres container with the new names on the same data
   volume, and the server runs the migration as it starts.

   ```sh
   git pull
   docker compose pull
   docker compose up -d
   ```

7. Check. The first query prints `127|f`, the others nothing:

   ```sh
   docker compose exec -T postgres sh -c 'psql -X -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
   select version, dirty from schema_migrations;
   select relname from pg_class where relname like 'instant%';
   select typname from pg_type where typname like 'instant%';
   SQL
   ```

   Then sign in to the dashboard, open an uploaded file, open an app's
   explorer, and check that a change made in one browser tab shows up in
   another.
8. Once the stack has run for a while, remove the old buckets yourself, for
   example with `rc bucket remove --force local/instant-bucket` in the same
   `createbuckets` container as in step 4.

`createbuckets` refuses only while the configured bucket does not exist. If
it refuses although you want to start on empty buckets under the new names
(the old ones hold nothing you need), create them yourself, then start
again:

```sh
docker compose run --rm --no-deps -T --entrypoint /bin/sh createbuckets -c 'rc alias set local http://storage:9000 "$ACCESS_KEY" "$SECRET_KEY" && rc bucket create --ignore-existing "local/$S3_BUCKET" && rc bucket create --ignore-existing "local/$S3_APP_BACKUPS_BUCKET"'
docker compose up -d
```

If the server stops at startup with `Dirty database version 127`, the
migration did not finish. The server's log names the cause. In most cases
it failed and was rolled back, and the database is as it was before; in one
case the process stopped after the migration committed and before it was
marked done. This prints `t` in that case and `f` in the other:

```sh
docker compose exec -T postgres sh -c 'psql -X -tA -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select to_regclass('sidekick_users') is not null;
SQL
```

With `t`, use `force 127` in the command below; with `f`, fix the cause from
the log and use `force 126`. Then start again:

```sh
docker compose run --rm --no-deps --entrypoint sh server -c 'migrate -database "$DATABASE_URL" -path resources/migrations force 126'
docker compose up -d
```

To go back to the previous release, restore the backup from step 1 into a
fresh stack (BACKUP.md, "Restore") with that release's images and the `env`
the backup holds. A backup made before the upgrade restores with the old
names, and the new server renames its tables when it starts on it.

A Stripe customer created by a server with `STRIPE_API_KEY` set carries the
metadata keys `instant_user_id` or `instant_org_id`. The server now writes and
reads `sidekick_user_id` and `sidekick_org_id`. Without a Stripe key nothing
changes.

### Swarm stack name and volumes

`deploy-swarm.sh` now deploys the stack as `sidekick`, not `instant`. Docker
puts the stack name in front of every service, network and volume, so a
stack deployed before keeps its data in the volumes `instant_backend-db`,
`instant_storage_data` and `instant_caddy_data`, and a new stack named
`sidekick` would start on empty ones. Copy them before the first deploy
under the new name. Until step 5 the stack is still `instant`: where
BACKUP.md and UPGRADE_DB.md name `sidekick_postgres` or `sidekick_server`,
use `instant_postgres` and `instant_server` instead.

1. Scale the server and dashboard down and wait until
   `docker service ps instant_server` shows no running task:
   `docker service scale instant_server=0 instant_www=0`.
2. Back up (BACKUP.md, "Swarm", with the `instant_` names), then run steps
   3 and 4 above against the old stack. Set `STORAGE_ACCESS_KEY` and
   `STORAGE_SECRET_KEY` in your shell to the values you deploy with. On the
   node that runs the `instant_postgres` task:

   ```sh
   pg=$(docker ps -q -f name=instant_postgres)
   docker exec -i "$pg" sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' <<'SQL'
   select 'create role sidekick_rename login superuser' where not exists (select from pg_roles where rolname = 'sidekick_rename') \gexec
   SQL
   docker exec -i "$pg" psql -X -v ON_ERROR_STOP=1 -U sidekick_rename -d postgres <<'SQL'
   select 'alter database instant rename to sidekick' where exists (select from pg_database where datname = 'instant') \gexec
   select 'alter role instant rename to sidekick' where exists (select from pg_roles where rolname = 'instant') \gexec
   select case when rolpassword like 'SCRAM-SHA-256$%' then 'password kept' else 'set the password again' end from pg_authid where rolname = 'sidekick';
   SQL
   docker exec -i "$pg" psql -X -v ON_ERROR_STOP=1 -U sidekick -d sidekick -c 'drop role sidekick_rename'
   ```

   On the node that runs the `instant_storage` task, run the storage client
   in that task's network namespace (`--network container:`), which works
   whether or not the stack's overlay network is attachable:

   ```sh
   st=$(docker ps -q -f name=instant_storage)
   docker run --rm --network "container:$st" -e ACCESS_KEY="$STORAGE_ACCESS_KEY" -e SECRET_KEY="$STORAGE_SECRET_KEY" \
     --entrypoint /bin/sh rustfs/rc:v0.1.38 -c '
   set -e
   rc alias set local http://127.0.0.1:9000 "$ACCESS_KEY" "$SECRET_KEY"
   for b in bucket backups; do
     rc bucket create --ignore-existing "local/sidekick-$b"
     rc object copy -r "local/instant-$b/" "local/sidekick-$b/"
     rc diff -r "local/instant-$b" "local/sidekick-$b"
   done'
   ```

3. Remove the old stack. Its volumes stay: `docker stack rm instant`.
4. On each node that holds one of the volumes (the nodes the `postgres`,
   `storage` and `caddy` services were placed on), copy it into a volume
   with the new name:

   ```sh
   for v in backend-db storage_data caddy_data; do
     docker volume inspect "instant_$v" > /dev/null 2>&1 || continue
     docker volume create "sidekick_$v"
     docker run --rm -v "instant_$v:/from:ro" -v "sidekick_$v:/to" alpine:3 cp -a /from/. /to/
   done
   ```

5. Only after step 4 has run on every one of those nodes, deploy with
   `deploy-swarm.sh` and the new names in its environment
   (`POSTGRES_USER=sidekick`, `POSTGRES_DB=sidekick`, the two buckets).
   `deploy-swarm.sh` refuses while a stack named `instant` runs, and while the
   node it connects to has `instant_backend-db` or `instant_storage_data`
   without the `sidekick_` copy; it cannot see the volumes of other nodes.
6. Check as in step 7 with `name=sidekick_postgres`. In swarm the server
   starts even when `createbuckets` refuses to create a bucket, so also read
   that job's log: `docker service logs sidekick_createbuckets` must not show
   `a bucket with the old default name exists`. Remove the `instant_*`
   volumes yourself once the new stack has run for a while.

## Images

The compose files and `swarm.yml` pull SidekickDB's images from
`ghcr.io/sidekickdb`: `server` and `dashboard` (tag `latest`) and `postgresql`
(Postgres 17 with `pg_hint_plan` and `wal2json`). They are public, so no login
is needed. To stay on one release, set a version tag in `.env`:

```
SERVER_IMAGE=ghcr.io/sidekickdb/server:v2.0.3
DASHBOARD_IMAGE=ghcr.io/sidekickdb/dashboard:v2.0.3
```

Image versions are numbered separately from the `@sidekickdb/*` npm packages.
A `v2.0.3` image does not mean the npm packages have a 2.0.3 release, or the
other way round.

Each image has the licence in `/licenses/`.

## Local development

`docker-compose.local.yml` is for local development only. It builds the server
and dashboard from source, binds every port to `127.0.0.1`, and falls back to
the well-known credentials `pass` (Postgres) and `rustfsadmin` (storage) when
`.env` does not set them. Do not use it for a deployment.

## Postgres port

Docker-published ports bypass host firewalls such as ufw, so a port published
on all interfaces is open to the internet on a typical VPS. The server reaches
Postgres over the Docker network and needs no published port.

- `docker-compose.yml` publishes Postgres on `127.0.0.1:8890`, reachable from
  the host only. To reach it from another machine, prefer an SSH tunnel
  (`ssh -L 8890:127.0.0.1:8890 user@host`). To publish it on another address,
  set `POSTGRES_BIND_ADDRESS` in `.env`, for example `0.0.0.0` for every
  interface, and restrict the port in your provider's firewall.
- `docker-compose.with-caddy.yml` does not publish Postgres.
- `swarm.yml` does not publish Postgres, because swarm publishes on every
  node's interfaces and ignores a host address. Use
  `docker exec -it $(docker ps -q -f name=sidekick_postgres) sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`
  on the node that runs it. To publish it anyway, deploy with an extra file
  that publishes it on that node, and restrict the port in your provider's
  firewall:

  ```yaml
  # swarm.postgres-port.yml
  services:
    postgres:
      ports:
        - target: 5432
          published: 8890
          mode: host
  ```

  ```sh
  docker stack deploy -c swarm.yml -c swarm.postgres-port.yml sidekick
  ```

  `deploy-swarm.sh` deploys `swarm.yml` alone.

## Postgres JIT

The compose files and `swarm.yml` start Postgres with `-c jit=off`, so
Postgres does not compile parts of a query to machine code with LLVM. JIT can
make long analytical queries faster, but it adds compile time to every query
whose estimated cost passes `jit_above_cost`.

To check a transaction's permissions, the server loads every entity the
transaction touches in one query, with one sub-query per entity. For a large
transaction that is one large query, and JIT spends its time compiling it. In
CI, that query for a cascade delete of 1,365 entities took 3.6 s with JIT on
(9,556 functions compiled) and about 0.3 s with JIT off. In four other CI runs
the same query passed the server's 30 s query timeout; that JIT caused those
timeouts is inferred from where they happened, not measured. Nothing was
measured on a production-sized database.

To turn JIT back on, delete the two lines `- "-c"` and `- "jit=off"` from the
`command:` of the `postgres` service and recreate the container. To keep the
shipped file unchanged, set `command:` for `postgres` in a compose override
file instead; Compose replaces the whole list, so repeat the other flags
without `jit=off`. A flag on the command line takes precedence over
`ALTER SYSTEM`, so `ALTER SYSTEM SET jit = on` has no effect while the flag is
there. A single session can still run `SET jit = on`.

## Server memory

The server container has a memory limit, `SERVER_MEMORY_LIMIT` (default `2g`),
and `JAVA_OPTS` defaults to:

```
-XX:MaxRAMPercentage=60 -Djdk.nio.maxCachedBufferSize=131072 -XX:TrimNativeHeapInterval=60000
```

The heap may grow to 60% of the container limit (1.2 GiB with the default),
leaving the rest for metaspace, thread stacks and native buffers. Without a
container limit the JVM would size its heap from host memory instead. The other
two flags are the native-memory settings upstream uses for its own deployment:
they cap the size of cached NIO buffers and return freed native memory to the
OS every 60 seconds. Raise `SERVER_MEMORY_LIMIT` on a bigger host; setting
`JAVA_OPTS` replaces all three defaults, so repeat the ones you want to keep.

Direct (off-heap) buffer memory is not capped separately: the JVM allows it to
grow as large as the heap, so heap plus direct memory can in principle exceed
the container limit, and the kernel then kills the container. If that happens,
raise `SERVER_MEMORY_LIMIT`, or lower `-XX:MaxRAMPercentage` or add
`-XX:MaxDirectMemorySize=...` in `JAVA_OPTS`.

### Query cache

The server keeps recent query results in a cache, one per app with connected
clients. Its limit is a weight that estimates the heap the results take (four
times the size of the result rows Postgres sends). By default the limit is a
quarter of the maximum heap, at most 500 MiB (upstream's fixed limit): about
300 MiB with the defaults above, growing with the heap when you raise
`SERVER_MEMORY_LIMIT` until the heap reaches 2 GiB. Set
`SIDEKICK_QUERY_CACHE_MAX_BYTES` to choose it yourself, in bytes or with a `k`,
`m` or `g` suffix (`512m`, `2g`). An invalid value stops the server at startup.

The limit applies to each app's cache on its own, so with several busy apps the
caches together can take more. Lower the limit, or raise `SERVER_MEMORY_LIMIT`,
if the server runs out of heap with many active apps.

## Runtime mode

The server runs in the **self-hosted** runtime mode, set by
`SIDEKICK_RUNTIME_MODE`. The compose files and the
server image default to `self-hosted`; `default` gives upstream's development
behaviour, which a server started outside these files also gets. Any other
value, or `self-hosted` together with `PRODUCTION=true` or `STAGING=true`,
stops the server at startup with a message naming the variable.

In the self-hosted mode:

- Startup skips three jobs of upstream's hosted service: the `app-proxy` flag
  listener (its backend-migration tool), the join-room analytics logger, and the
  Postgres hint-plan experiment.
- nREPL (port 6005 inside the container, bound to `127.0.0.1`) does not start
  unless `SIDEKICK_NREPL=true`. Whoever connects to it can run any code in the
  server process, with the database credentials and the keys from
  `override.edn`. Only `docker exec` into the server container reaches it: do
  not publish the port and do not set `NREPL_BIND_ADDRESS`. Leave it off unless
  you are debugging. In the `default` mode the server starts nREPL whatever
  `SIDEKICK_NREPL` says, still on `127.0.0.1`.
- Behaviour meant for developing the server is off: SSE requests and stream
  reads are always served locally (in development about half go through
  Hazelcast or gRPC on purpose), and responses and WebSocket `init-ok` carry no
  server hostname and port.
- OAuth cookies are marked `Secure` when `SIDEKICK_BACKEND_URL` is `https`. A
  plain-`http` deployment such as `http://localhost:8888` keeps working.
- Temporary apps are off until you turn them on; see
  [Temporary apps](#temporary-apps).
- **A startup error stops the server** (exit code 1) instead of leaving it
  running half-initialised. `EXIT_ON_ERROR=false` keeps the old behaviour.
  With a restart policy (`restart: always`, or a swarm service) this shows as
  a server that restarts over and over: read the reason with
  `docker compose logs server`, and look for `Error in startup` just before
  each exit.

To switch it off, set `SIDEKICK_RUNTIME_MODE=default` in `.env` (or pass
`-e SIDEKICK_RUNTIME_MODE=default` to `docker run`) and recreate the server.

## Temporary apps

Temporary apps are apps created without signing in, for example by
`create-sidekick-app` and `@sidekickdb/cli` without a login, and by
`PlatformApi.createTemporaryApp`. In the self-hosted mode they are off by
default, and a request for one gets a message saying that they are turned off
on this server.

Whoever creates a temporary app gets its admin token: they can store data and
files and send sign-in emails through this server's email provider until the
app expires. Clients are told it expires after 14 days; the daily sweep (5:00,
US Eastern time) deletes it once it is more than 15 days old, so it is removed
15 to 16 days after it was created.

To turn them on, open **Deployment Settings** in the dashboard and switch on
**Allow temporary app creation** under **Temporary apps**, or set
`SIDEKICK_TEMPORARY_APPS_ENABLED=true` in `.env` and recreate the server. A
value saved in Deployment Settings always wins over the variable, in both
directions. Any value other than `true`, `false` or empty stops the server at
startup.

While they are on, two limits apply. A flag saved in the config app's `flags`
(Deployment Settings, **Advanced settings**) takes effect without a restart
and wins over the variable; the variable wins over the default. A variable
that is not a whole number above 0 stops the server at startup.

| Limit | Default | Variable | Flag (`setting`) and `value` |
|---|---|---|---|
| Temporary apps created per client address | 30 per 60 minutes | `SIDEKICK_TEMPORARY_APPS_RATE_LIMIT` (per hour) | `ephemeral-app-ip-rate-limit`, `{"capacity": 30, "windowMinutes": 60}` |
| Temporary apps that exist at once | 1000 | `SIDEKICK_TEMPORARY_APPS_MAX_COUNT` | `ephemeral-apps-max-count`, a positive integer |

A request over the first limit gets HTTP 429 with the time to wait. Once the
second is reached, every request gets HTTP 400 until the count drops: each
temporary app counts until the sweep deletes it, 15 to 16 days after it was
created. To make room sooner, raise the flag or the variable, turn temporary
apps off, or delete temporary apps.

The client address is the `X-Forwarded-For` header. The Caddy setup
(`docker-compose.with-caddy.yml`) replaces it with the caller's address. Do
not publish the server's port without a proxy in front that sets the header
itself; a proxy that appends to the header the caller sent (nginx's
`$proxy_add_x_forwarded_for`) does not count. In `swarm.yml`, Caddy's ports
use ingress-mode publishing, so clients may reach Caddy from one address and
share one limit.

Upgrading: a deployment that saved the setting in Deployment Settings keeps
that value. One that never changed it has temporary apps off after the
upgrade; turn them on as above if you use them.

## Restarts and rolling updates

When the server stops (`docker compose restart`, a new image, or a rolling
update of the two replicas in `swarm.yml`), it stops accepting new requests and
then closes its WebSockets at a steady rate over 20 seconds, at most one per
second apart. Clients reconnect on their own and send again any changes that
were not yet acknowledged, so a restart reaches them as reconnects spread over
that time instead of all at once.

Set `SIDEKICK_SHUTDOWN_DRAIN_SECONDS` to a whole number of seconds from 0 to
3600 to change it; `0` closes every connection at once. Any other value stops
the server at startup with a message naming the variable (earlier versions
logged a warning and used 20 seconds). The compose files and `swarm.yml` give
the server 60 seconds to stop (`stop_grace_period`) before Docker kills it.
After the drain the server waits up to 20 seconds for open requests and then
stops its background jobs, so keep the drain below about 35 seconds or raise
`stop_grace_period` with it. Outside the self-hosted mode, an unset value keeps
upstream's drain: 1 second in development and 4 minutes otherwise.

### Upgrading across the server namespace rename

Upgrading across the release that renamed the server namespaces to
`sidekick.*`: stop every replica first (`docker service scale <stack>_server=0`
for `swarm.yml`) instead of a rolling update, since replicas of the two
releases cannot share tasks over Hazelcast. Deploying the new release
(`deploy-swarm.sh` or `docker stack deploy`) sets the replica count from
`swarm.yml` again. A single server (`docker-compose.yml`) only needs the new
image.

## Startup and DNS

The server only prefetches Google's OpenID configuration and signing keys at
startup when dashboard Google sign-in is configured
(`SIDEKICK_DASHBOARD_GOOGLE_OAUTH_CLIENT_ID` and `_SECRET`). Otherwise they are
fetched on first use, for example when an app uses Google sign-in.

Outbound requests to user-supplied URLs (webhooks, OAuth discovery and keys)
resolve hostnames with DNS-over-HTTPS through Cloudflare and Google by default.
Set `SIDEKICK_DNS_OVER_HTTPS_URLS` to a comma-separated list of DoH endpoints to
use your own, or to `system` to use only the system resolver. Private and
loopback addresses are rejected in every mode.

There is no automatic fallback from DoH to the system resolver. Public DoH
cannot resolve names that exist only inside your network (`/etc/hosts`, search
domains, Docker's embedded DNS, private zones), which keeps app owners from
pointing a webhook or an OAuth provider at an internal service by name. On a
network that blocks the DoH endpoints, those requests fail with a DNS error
after up to 10 seconds; set `SIDEKICK_DNS_OVER_HTTPS_URLS=system` there. With
`system`, internal names resolve, and the address filter is the only
protection left: it rejects private, loopback and link-local addresses, but
not internal services that use public address space.

## Object storage

The compose files run [RustFS](https://rustfs.com), an S3-compatible object
store, as the `storage` service (image `rustfs/rustfs:1.0.6`). The
`createbuckets` service creates `S3_BUCKET` and `S3_APP_BACKUPS_BUCKET` with the
RustFS client (`rustfs/rc:v0.1.38`). Both images can be changed with
`STORAGE_IMAGE` and `STORAGE_CLIENT_IMAGE`; see `.env.example`. The RustFS
console listens on port 9001.

Two settings exist only because of RustFS 1.0.6 behaviour:

- The server runs with `AWS_REQUEST_CHECKSUM_CALCULATION=when_required`.
  Backups upload with `Content-Encoding: zstd`; with the AWS SDK's default
  checksum mode the request carries a second Content-Encoding (`aws-chunked`)
  and RustFS rejects it with `duplicate header: content-encoding`.
- `createbuckets` sets CORS rules (GET and HEAD from any origin) on both
  buckets. MinIO allowed every origin by default; RustFS sends no CORS headers
  without bucket rules, which blocks browser `fetch()` of file URLs.

Upgrading from the MinIO-based compose files: MinIO ran as the `minio` service
with its data in the `minio_data` volume. The `storage` service starts with an
empty `storage_data` volume, so existing files are not carried over. Copy the
buckets to the new store with an S3 client before switching, and change
`S3_ENDPOINT` in `.env` from `http://minio:9000` to `http://storage:9000`.
The upstream `minio/minio` and `minio/mc` images are no longer on Docker Hub.
Like the compose files, `swarm.yml` reads only `STORAGE_ACCESS_KEY` and
`STORAGE_SECRET_KEY` (formerly `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD`) and
refuses to deploy without them.

### Lifecycle rule for app backups

The server tags every file of an app backup with `expire=true` and never
deletes those files itself. The dashboard stops offering a backup after its
expiry (30 days by default for a backup made from the dashboard), and
deleting a backup there only hides it. Removing the files is left to a
lifecycle rule on `S3_APP_BACKUPS_BUCKET`.

`createbuckets` sets that rule on the bundled store, as `rc bucket lifecycle
rule import` of this rule:

```json
{
  "rules": [
    {
      "id": "expire-app-backups",
      "status": "Enabled",
      "tags": { "expire": "true" },
      "expiration": { "days": 32 }
    }
  ]
}
```

It removes files tagged `expire=true` 32 days after they were written, rounded
up to the next midnight UTC, and leaves every other file in the bucket alone.
32 days is the limit the server keeps a backup's expiry under. To see the rule,
run this next to your compose file (add `-f <file>` after `docker compose` if
it is not `docker-compose.yml`):

```sh
docker compose run --rm --no-deps --entrypoint /bin/sh createbuckets -c \
  'rc alias set local http://storage:9000 "$ACCESS_KEY" "$SECRET_KEY" >/dev/null &&
   rc bucket lifecycle rule export "local/$S3_APP_BACKUPS_BUCKET"'
```

The rule in the output must have `"tags"` with `"expire": "true"`:

```
      "tags": {
        "expire": "true"
      },
```

A rule without that tag would apply to every file in the bucket.
`rc bucket lifecycle rule list` does not show the tag, so use `export`.

- The import runs on every start and replaces every lifecycle rule on that
  bucket, so a rule you add there by hand is removed at the next start.
- If the import fails, `createbuckets` fails. The compose files start the
  server only after `createbuckets` succeeds; in swarm the task is retried.
- The rule also applies to files written before it was set. After an
  upgrade, the next lifecycle scan removes the files of backups made more
  than 32 days earlier (seen with RustFS 1.0.6 and a shortened lifecycle day
  in a test). The server already hides those backups and refuses to download
  or restore them.
- `createbuckets` always configures the bundled `storage` service. With an
  external store it sets the rule on a bucket of the same name in the bundled
  store, which the server does not use, and the bucket the server does use
  gets no rule from it.

On AWS S3, add the same rule to your backups bucket yourself. This command
replaces the bucket's lifecycle configuration:

```sh
aws s3api put-bucket-lifecycle-configuration --bucket <your backups bucket> \
  --lifecycle-configuration '{"Rules":[{"ID":"expire-app-backups","Status":"Enabled","Filter":{"Tag":{"Key":"expire","Value":"true"}},"Expiration":{"Days":32}}]}'
```

Also set `AWS_REGION` to your buckets' region. When it is unset or blank the
server takes `:s3-region` from `override.edn`, and uses `us-east-1` when that
is not set either.

### Cloudflare R2

File URLs are presigned with `S3_PUBLIC_ENDPOINT`, with the bucket in the path.
For R2, set both `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` to R2's S3 API domain,
`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. Do not point
`S3_PUBLIC_ENDPOINT` at an R2 custom domain: R2 does not accept presigned URLs
on custom domains (see Cloudflare's
[presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
page), so file URLs would not load.

App backups on R2 are untested. Cloudflare's
[S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/) page
lists the `x-amz-tagging` header of PutObject as unsupported, and the server
sends it with every backup file. Whether R2 ignores the header or rejects the
upload has not been checked. Cloudflare's
[object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
page describes rules that filter by key prefix and names no tag filter, so the
rule above cannot be set there. If
you use R2 for backups, give `S3_APP_BACKUPS_BUCKET` a bucket that holds
nothing but app backups and add a rule that deletes objects 32 days after
they were written. Such a rule deletes everything in that bucket at that age.
