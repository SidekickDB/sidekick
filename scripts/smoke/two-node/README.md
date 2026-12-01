# Two-node smoke test

`self-hosting/swarm.yml` runs the server with `replicas: 2`. This test boots
two server nodes against one Postgres and checks that they work as one
cluster:

- **write-a-to-b**: a client on node B subscribes to a query, a client on
  node A writes, and B sees the write. A subscriber on A watches the same
  query, so a failure shows whether the write reached its own node.
- **write-b-to-a**: the same in the other direction.
- **stream-a-to-b**: a client on A opens a write stream and writes part of
  it, a client on B starts reading it, A writes the rest and closes it, and B
  must read it in full. A reader asks the node that holds the stream's writer
  for it over gRPC (port 5801); once a stream is closed it is served from file
  storage instead, which is why B starts reading while the stream is open.
- **stream-b-to-a**: the same in the other direction.
- **presence**: a client on A and a client on B join one room and each sees
  the other (Hazelcast's shared rooms map, port 5701).

Before those checks, `run.mjs` asks the running Postgres `show jit` and fails
unless it answers `off`, the setting the shipped compose file passes (see
"Postgres JIT" in `self-hosting/README.md`). It also reads the backups bucket's
lifecycle rules back with `rc bucket lifecycle rule export` and fails unless
one enabled rule matches the tag `expire=true` and expires after 32 days (the
rule `createbuckets` sets, see "Object storage" in `self-hosting/README.md`).
It then puts a file tagged `expire=true` from inside the storage container,
fails unless a HEAD on it returns `x-amz-expiration` naming that rule with a
date 32 to 33 days out, and deletes the file. Nothing waits for the removal
itself.

The stream checks and presence need the nodes to form a cluster; the write
checks do not. Each node invalidates its live queries from its own Postgres
replication slot (`invalidator_<process-id>`), so the write checks pass even
when the nodes do not find each other. A node finds the node that holds a
stream's writer through Hazelcast's member list; without it the reader gets no
data. With `SWARM_SERVICE_NAME` removed, both write checks passed and presence
and both stream checks failed. The singleton invalidator, which holds one shared
slot and forwards WAL records to the other nodes over gRPC (port 5801), has
no effect a client can see, so this test does not check it.

With `--upgrade-from <image>` (the workflow passes the last release,
`ghcr.io/sidekickdb/server:latest`, unless its `upgrade_from` input is
`none`), both nodes first run that released image with the database, user
and bucket names of a deployment from before the SQL rename. `upgrade-data.mjs`
writes an app's data through node A with `@sidekickdb/core` built at the
commit the image was built from (`released-client.mjs`: the image's
`org.opencontainers.image.revision` label, fetched from this repository's URL), as
a client newer than the released server may speak a wire format it does not
know. An image without that label fails the test. A tagged probe file goes into each
bucket, and the rows of every renamed table are counted. The test then stops
both nodes, runs the upgrade steps from "Renaming the database, user and
buckets" in `self-hosting/UPGRADE.md`, and starts the built image. It fails
unless the migrations ran to the latest one and are not dirty, nothing in the
database is still named for the old project, the server connects as
`sidekick` to `sidekick`, the row counts are unchanged, node B returns the
app's data, and both probe files and their tags are in the new buckets. It
also fails unless the six users the migrations seed had their old addresses
before and have their `sidekick.invalid` addresses (migration
`128_sidekick_seed_user_emails`) and a disabled dashboard login after, no
user has an address at the old domain, and a temporary app made on node B
belongs to the seeded creator and is found again as a temporary app. Reading
the data after the upgrade, and everything after it, uses the core built from
the checkout; `result.json` names both (`upgrade.write_client`,
`upgrade.read_client`, and `core` in each data step). The checks above then
run on the upgraded stack. Each data check records what
its session received from the server (`trace` in `result.json`).

With `--restart`, it also writes data before node A restarts and reads it
afterwards through new sessions on both nodes.

Two limits. `renameDatabase` and `copyBuckets` in `run.mjs` repeat the
commands of `self-hosting/UPGRADE.md` rather than reading them, so a change
to one must be made to the other by hand. And once a server image with
migrations `127_sidekick_names` and `128_sidekick_seed_user_emails` is
released as `latest`, upgrading from `latest` no longer runs them; pass
`upgrade_from` with an older image (such as
`ghcr.io/sidekickdb/server:v2.0.3`) to test it again.

It runs on GitHub Actions in `.github/workflows/sidekick-two-node-smoke.yml`.

It builds an image, starts and deletes containers and volumes. Run it on a
disposable machine, not a workstation with other Docker workloads.

## Running

On GitHub: **Actions → Two-node smoke test → Run workflow**. The `restart`
input also restarts node A after the first pass and runs the checks again.
It also runs on pull requests that change `self-hosting/` (other than
Markdown files), the server's clustering code (`server/src/sidekick/reactive/ephemeral.clj`,
`reactive/invalidator.clj`, `util/hazelcast.clj`, `grpc*.clj`, `config.clj`,
`model/app_stream.clj`),
the system catalog migration that both nodes run at startup
(`server/src/sidekick/system_catalog_migration.clj`),
the server's startup (`server/src/sidekick/core.clj`), the database and WAL
code (`server/src/sidekick/jdbc/`),
`server/deps.edn` (Hazelcast and gRPC versions), the self-hosted Dockerfile,
the shared client helper
(`scripts/bench/self-hosted/client.mjs`), this directory or the workflow. The job summary
shows the result; the artifact has `result.json` and every container's log.

Locally, with Docker, Node 24 and pnpm:

```sh
(cd client && pnpm i --frozen-lockfile && pnpm exec turbo run build --filter='@sidekickdb/core...')
node scripts/smoke/two-node/run.mjs --out two-node-out [--restart]
```

`--upgrade-from <image>` also needs network access to fetch the image's
commit from GitHub. GitHub serves a commit by id from any fork of this
repository, so the image's label alone chooses the code that is built and
whose install scripts run on your machine: use `--upgrade-from` only with
images you trust (CI upgrades from the project's own released image by
default, with a read-only token). `--skip-build` reuses the `sidekick-smoke/server:local` image. The nodes are
published on `127.0.0.1:8881` and `127.0.0.1:8882`, and the shipped compose
file publishes Postgres on `127.0.0.1:8890`; those ports must be free.

## How the nodes find each other

`run.mjs` uses `self-hosting/docker-compose.yml` unchanged, plus
`compose.two-node.yml`, which changes only the `server` service:

- `deploy.replicas: 2`, as in `swarm.yml`;
- `SWARM_SERVICE_NAME=server`, as in `swarm.yml`. This selects the swarm
  branch of `init-hz` in `server/src/sidekick/reactive/ephemeral.clj`: it
  resolves `tasks.server`, gives Hazelcast every address it gets as a TCP/IP
  member on port 5701, and uses its own address among them as its public
  address. gRPC between nodes goes to that address on port 5801;
- the network alias `tasks.server` on both containers. Swarm's DNS answers
  `tasks.server` with every replica's address; Docker's embedded DNS answers
  a shared alias the same way;
- one `override.edn`, generated once with `start.sh generate-override-config`
  and mounted read-only into both nodes, where `swarm.yml` mounts the
  `server_config` secret. The shared `server_config` volume of the compose
  file is not used;
- one loopback port per node, so each client talks to one node;
- `SIDEKICK_TEMPORARY_APPS_ENABLED=true` and
  `SIDEKICK_TEMPORARY_APPS_RATE_LIMIT=1000`: the smoke test creates temporary
  apps, which are off by default in the self-hosted mode.

So discovery, membership and presence run the same code path as in a swarm
deployment: the same server image, environment, startup script and ports.

## What is not the same as `swarm.yml`

- Not a swarm: no swarm mode, no overlay network, no routing mesh, no
  `docker stack deploy`, no swarm secret. Both nodes run on one Docker host
  on one bridge network. Problems that only appear across hosts (overlay MTU,
  firewalls between hosts, the `docker_gwbridge` interface that
  `get-swarm-ip` has to skip) are not covered.
- No Caddy in front: clients connect to a node directly, so the load
  balancer's behaviour (sticky sessions, WebSocket upgrades, health-based
  routing) is not tested.
- No restart policy: Compose starts each node once. In swarm a crashed
  replica is restarted. A node that exits makes the test fail.
- Swarm restarts and reschedules replicas on its own; here only `--restart`
  restarts node A, once, with `docker restart` (same address).
- Two nodes only, one Postgres, one runner. It says nothing about load,
  failover of Postgres or more than two nodes.
- Not covered: the gRPC forwarding of the singleton invalidator (see above),
  a stream whose writer moves to another node, SSE, files, the dashboard,
  rate limits shared across nodes.
