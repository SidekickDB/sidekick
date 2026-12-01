# Upgrading an existing deployment

These notes are for a deployment created with an earlier release, whose
variable names, defaults and stack name have changed since. Read them all
before pulling the new compose files and images. A new deployment does not
need them: start with [README.md](README.md).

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
  [Variable names](README.md#variable-names)). A setting left in `.env` under
  its name from before the rename is ignored, and the compose files do not
  pass it to the server, so the server cannot warn about it. Before starting
  the new release, run this in the directory with your `.env`. It only reads
  the file and prints the names still to rename, never their values; it
  prints nothing when there are none:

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
  [Runtime mode](README.md#runtime-mode) for what changes and how to switch
  it off.
- The server's namespaces are `sidekick.*`: the image starts `sidekick.core`,
  and metric and log names that were `instant.*` are `sidekick.*` (for
  example `sidekick.server.active-connections`), so update any alert or
  dashboard on them. With two replicas in `swarm.yml`, stop both for this
  upgrade instead of a rolling update; see
  [Upgrading across the server namespace rename](README.md#upgrading-across-the-server-namespace-rename).
- The server container now has a memory limit (`SERVER_MEMORY_LIMIT`, default
  `2g`) and the heap is 60% of it. Before, there was no limit and the heap
  could grow to a quarter of the host's memory. On a host with more than about
  5 GB of memory the new default is a smaller heap than you had: raise
  `SERVER_MEMORY_LIMIT` to keep it. See [Server memory](README.md#server-memory).
- Postgres is no longer reachable from other machines. `docker-compose.yml`
  publishes port 8890 on `127.0.0.1` only, and `swarm.yml` does not publish it.
  See [Postgres port](README.md#postgres-port) if a tool on another machine
  connects to it.
- Query updates are sent under new field names (`sideql-query`,
  `sideql-result`). Upgrade the server and your apps' SidekickDB packages
  together. The new server refuses an app on packages from an earlier
  release, or on packages under the earlier package name, when the app
  connects or the admin SDK subscribes, with the error "This server needs the
  @sidekickdb/* client packages at 3.x or later. Upgrade to them, or replace
  the packages this app uses with them." An app on the
  new packages against an earlier server still gets the first result of each
  query, but no updates after it: every update fails in the client with
  `TypeError: Cannot read properties of undefined (reading 'forEach')`, and
  an admin `subscribeQuery` receives results with no data.
- The query language is now called SideQL and the transaction language
  SideML. The packages export the query types only under their new names,
  with no alias for the old ones: `SideQLEntity`, `SideQLEntitySubquery`,
  `SideQLResult`, `SideQLFields`, `SideQLParams`, `SideQLResponse`,
  `SideQLLifecycleState`, `SideQLOptions`, `SideQLQueryEntityResult`,
  `SideQLQueryParams` and `SideQLSubscriptionState`. Rename each import of
  such a type to the name with the `SideQL` prefix; TypeScript reports every
  one still to rename. The CLI's `query` command, the MCP server's tools and
  the dashboard's query inspector say "SideQL query".
- The docs pages on reading and writing data moved to `/docs/sideql` and
  `/docs/sideml` (also as `.md`, anchors kept). Their old addresses return
  404, with no redirect: update links and bookmarks to them. The old and new
  addresses are in [UPSTREAM.md](../UPSTREAM.md#sideql-rename).
- The query language is now called SideQL on the server too. If you set the
  topic compiler toggle in the config app under its old name, set
  `sideql-topic-compiler` instead; a row under the old name is ignored and
  the compiler returns to its default, on. Span, store transaction and trace
  attribute names that carried the old name now say `sideql` (for example
  `sideql/query-nested`, `sideql-query-reactive!`,
  `store/add-sideql-query!` and the attribute `sideql-query`), so update
  alerts and dashboards on them. The full list, old and new, is in
  [UPSTREAM.md](../UPSTREAM.md#sideql-rename).
- Postgres now runs with JIT off; see [Postgres JIT](README.md#postgres-jit).
  The setting is a flag in the container's command, so it applies when the
  Postgres container restarts with the new file: `docker compose up -d`
  recreates it because its command changed, and `docker stack deploy` (which
  `deploy-swarm.sh` runs) restarts the single Postgres replica. Either way the
  database is unavailable while Postgres restarts. The server is not
  restarted; it reconnects on its own. Nothing is written to the data volume,
  so removing the flag later turns JIT back on.

## Renaming the storage keys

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

## Renaming the database, user and buckets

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

## Swarm stack name and volumes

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
