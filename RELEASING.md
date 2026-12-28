# Releasing SidekickDB

SidekickDB publishes two kinds of artefacts, both from GitHub Actions and both
started by hand from `main`:

| What | Workflow | Where | Credential |
|---|---|---|---|
| 17 npm packages: `@sidekickdb/{admin, cli, components, core, expo-sqlite, platform, react, react-common, react-native, react-native-mmkv, resumable-stream, solidjs, svelte, version, vue, webhooks}` and `create-sidekick-app` | `.github/workflows/sidekick-release-npm.yml` | npmjs.com | npm trusted publishing (GitHub OIDC), no npm token |
| `ghcr.io/sidekickdb/server`, `ghcr.io/sidekickdb/dashboard`, `ghcr.io/sidekickdb/postgresql`, `ghcr.io/sidekickdb/site` (linux/amd64 + linux/arm64) | `.github/workflows/sidekick-release-images.yml` | GitHub Container Registry | the workflow's `GITHUB_TOKEN` |

There are no npm tokens in this repository or its secrets, and none should be
added: npm accepts a publish only from the release workflow, in the
`npm-release` environment, of `SidekickDB/sidekick`. Upstream's own publish and
deploy jobs stay disabled (see `UPSTREAM.md`, CI lockdown).

The npm workflow has two jobs so that no dependency code ever runs next to the
publish credential:

- `build` (`contents: read` only): installs, builds and packs the packages
  (`sidekick-release-npm.mjs pack`) and uploads the tarballs with a manifest.
  Packing copies the repository's `LICENSE.md` and `NOTICE` into every package
  and removes them again afterwards, so each tarball carries both.
- `publish` (`id-token: write`, `npm-release` environment): no install and no
  build. It checks out only the release script, the package manifests and
  `version.ts`, checks the downloaded tarballs against them (version, names,
  order, file list, the name and version inside each tarball, and that each
  tarball has `LICENSE.md` and `NOTICE`) and runs
  `npm publish` (`sidekick-release-npm.mjs publish-tarballs`).

## One-time setup (repository owner)

Do these once, in this order. Steps 2 and 3 run on your own machine, logged in
to npm with the account that owns the `sidekickdb` org. They need a recent npm
11 with the `npm trust` command (`npm install -g npm@latest`); they do not need
`pnpm install`.

### 1. GitHub environments

In **Settings → Environments** of `SidekickDB/sidekick`, create `npm-release`
and `image-release`. For each one:

- **Required reviewers**: add yourself, so every release waits for your click.
- **Deployment branches and tags**: Selected branches, add `main`.

The workflows would create the environments on their first run otherwise, but
without those protections.

### 2. Claim the npm names (first publish)

npm can only attach a trusted publisher to a package that exists, so each name
first gets a placeholder, the lowest `0.0.N` the name has never had (usually
`0.0.0`; npm never accepts a version twice, also after an unpublish):

```sh
git switch main && git pull
cd client
npm whoami                                              # the sidekickdb org owner
node scripts/sidekick-release-npm.mjs claim-names --dry-run
node scripts/sidekick-release-npm.mjs claim-names
```

The script skips names that already exist (`create-sidekick-app` does) and
publishes only a `package.json` and a README for the others, with
`--access public`. npm asks for 2FA itself: a one-time code, or a browser link.
If the browser page offers to skip 2FA for a few minutes, accepting it saves
entering a code for each of the 16 packages. Re-running is safe.

### 3. Trust the release workflow

```sh
node scripts/sidekick-release-npm.mjs trust --dry-run
node scripts/sidekick-release-npm.mjs trust
```

This runs, for every package:

```sh
npm trust github <package> --repository SidekickDB/sidekick \
  --file sidekick-release-npm.yml --environment npm-release --allow-publish --yes
```

npm asks for 2FA on the first call and offers to skip it for 5 minutes, which
covers all 17. A package that already has a trusted publisher fails; the script
lists failures at the end. Check one with `npm trust list @sidekickdb/core`.

Equivalent by hand: npmjs.com → package → **Settings** → **Trusted publishing**
→ GitHub Actions, organisation `SidekickDB`, repository `sidekick`, workflow
`sidekick-release-npm.yml`, environment `npm-release`.

Optional, afterwards: in each package's settings on npmjs.com, set
**Publishing access** to "Require two-factor authentication and disallow
tokens". Trusted publishing keeps working; every token-based publish is
refused.

### 4. Make the images public (after the first image push)

GHCR creates `server`, `dashboard`, `postgresql` and `site` under the
SidekickDB org as private packages. For each: github.com/orgs/SidekickDB/packages → package →
**Package settings** → **Change visibility** → Public. The images carry an
`org.opencontainers.image.source` label, so GitHub links them to this
repository.

## Releasing npm packages

1. Open a PR that changes `client/packages/version/src/version.ts` to the new
   version and merge it. All 17 packages are published with that version.
2. Actions → **Starters** → Run workflow, branch `main`, and wait until every
   starter is green. It scaffolds each create-sidekick-app starter from
   packages built from that commit and runs the project's install, build,
   type check, lint and Prettier check. Release only the commit that run
   checked: run it again whenever `main` moves before the release. The
   release workflow's `starters` job fails unless a successful Starters run
   started on `main` of this repository (by hand or by the weekly schedule)
   has the release commit; pull request runs do not count. To release
   without it, check `skip_starters` (`-f skip_starters=true`): the job then
   passes with a warning in its summary.
3. Actions → **Release npm packages (SidekickDB)** → Run workflow, branch
   `main`, `dry_run` checked (the default). The build job runs first; then
   approve the `npm-release` deployment for the publish job, which runs
   `npm publish --dry-run` for every package. Read the log.
4. Run it again with `dry_run` unchecked.

From the command line:

```sh
gh workflow run sidekick-starters.yml -R SidekickDB/sidekick --ref main
gh workflow run sidekick-release-npm.yml -R SidekickDB/sidekick --ref main \
  -f dry_run=false
```

Every release goes to the `latest` dist-tag; there is no `next` channel (a
plain version published under `next` could not be promoted by re-running,
since the version would already be on npm). Until the first release, `latest`
of every package is the empty `0.0.N` placeholder from `claim-names`. A version
that is already on npm is skipped, so a run that failed halfway can be re-run as it is; a run in which
every package is already published fails and asks for a version bump.

### Version rules

- Plain `vX.Y.Z` only, no `-next.0` or other suffix, and above `v0.22.75`. The
  server decides which protocol features a client gets from the core package
  version it reports in the session's `versions` map
  (`server/src/sidekick/reactive/session.clj`) and cannot parse suffixed
  versions, so such clients silently lose batched messages, skip-attrs and
  presence patches. `scripts/sidekick-release-npm.mjs`
  refuses other versions.
- SidekickDB has its own version line, starting at `v2.0.0`. `version.ts` is
  SidekickDB's and does not follow upstream's version: at an upstream sync,
  keep SidekickDB's value.
- A release that removes or renames anything a user's code, data or settings
  depends on bumps the major version.
- The version must stay above every minimum the server compares client
  versions against (`server/src/sidekick/reactive/session.clj` and
  `cli-min-version` in `server/src/sidekick/dash/routes.clj`). An upstream sync
  can raise one. `scripts/sidekick-release-npm.test.mjs` reads them from the
  server source and fails if the checked-in version is not above all of them;
  the release workflow runs that test before it builds, and
  `scripts/upstream/check.mjs` runs the same check on every sync. If it fails,
  raise `version.ts` above the new minimum.
- The server refuses clients whose `@sidekickdb/core` major version is below
  `min-client-major-version` (`server/src/sidekick/reactive/session.clj`) with
  a message to install the `@sidekickdb/*` packages at that major version or
  later. It is a constant on purpose and does not follow `version.ts`: a 3.1
  server accepts 3.0 clients. Raise it only in a release that breaks the wire
  format for older clients, so they get that message instead of failing
  silently, and raise it to that release's major version.

## Releasing images

Actions → **Release Docker images (SidekickDB)** → Run workflow, branch `main`.

- `push` unchecked (default): builds all four images for both architectures
  and pushes nothing.
- `push` checked: pushes `<sha>-amd64` / `<sha>-arm64`, then publishes
  multi-arch tags: `latest` and `<sha>` for server and dashboard (plus
  `version`, for example `v1.2.3`, when given), and
  `postgresql-17-pg-hint-plan` and `<sha>` for postgresql, and `latest` and
  `<sha>` for site (the landing site of sidekickdb.co, `client/Dockerfile.site`;
  it gets no `version` tag). The per-arch tags stay in the public packages
  next to the multi-arch ones.

The image `version` is numbered separately from the npm packages' version in
`version.ts`: an image release does not need a matching npm release.

Every image has the repository's `LICENSE.md` and `NOTICE` in `/licenses/`.
The Dockerfiles are upstream's and are not changed for this: the workflow
builds from a copy of the Dockerfile with one more `COPY` step at the end.
Check a pushed image with
`docker run --rm --entrypoint ls ghcr.io/sidekickdb/server /licenses`.

A push needs two approvals of the `image-release` environment: one for the
build matrix and one for the manifest job.

A version tag is never moved by accident. Every build job first runs
`scripts/release/check-version-tag.mjs`, with or without `push`: a malformed
`version`, or one that already exists on `server` or `dashboard`, fails it
before anything is built. Each manifest job checks its own image again just
before it publishes, since the tag can appear between the two jobs; there an
existing tag also passes when it already lists exactly this commit's
`<sha>-amd64` and `<sha>-arm64` images, which is what that job publishes. The
check reads the public packages anonymously and fails closed: a tag counts as
free only when ghcr.io answers 404 "manifest unknown", and any other answer, a
timeout or a network error fails the run. If ghcr.io ever rewords "manifest
unknown", every release fails at this check until
`scripts/release/check-version-tag.mjs` is updated, or a release is run with
`move_version_tag` on purpose. To move an existing version tag on
purpose, set `move_version_tag` (default unchecked), which skips the lookup.

To release the next version, replace `vX.Y.Z` in both commands with the next
unused version (an existing one is refused). The first line, run from a
checkout of `main`, must print `not found, free` for both images:

```sh
VERSION=vX.Y.Z MOVE_VERSION_TAG=false node scripts/release/check-version-tag.mjs server dashboard
gh workflow run sidekick-release-images.yml -R SidekickDB/sidekick --ref main \
  -f push=true -f version=vX.Y.Z
```

If a run fails, use **Re-run failed jobs**, never **Re-run all jobs**:

- A build job failed: nothing has been published yet (the manifest jobs wait
  for every build job). Re-run the failed jobs.
- A manifest job failed, before or after it published its tags (for example
  in the final `imagetools inspect`): re-run the failed jobs. Each manifest
  job checks only its own image, and a version tag that already lists this
  commit's per-arch images passes, so the re-run publishes the same images
  again. Do this only while that run is still the latest release: the job
  also moves `latest`, so re-running it after a newer release moves `latest`
  back to the older commit. After a newer release, release a new version
  instead.
- A re-run's manifest check refuses with "with images other than": another
  release published that version tag in between. Stop, find out which
  release it was, and release the next unused version.
- **Re-run all jobs** after a manifest job published a version tag fails in
  every build job, whose check accepts no existing tag. Cancel it and use
  **Re-run failed jobs** on the original run instead.

The self-hosting compose files default to these images: `latest` of server
and dashboard, and `postgresql-17-pg-hint-plan` of postgresql. A release that
moves `latest` is what a self-hoster gets on the next `docker compose pull`.
The server CI (`.github/workflows/clojure.yml`) runs its tests against the
postgresql image too.

Once a release with a `version` has published its tags, open a pull request
that moves the example pins to that version: the `SERVER_IMAGE` and
`DASHBOARD_IMAGE` lines under "Images" in `self-hosting/README.md`, and the
"set a version tag such as ..." comment above `SERVER_IMAGE` in
`self-hosting/.env.example`. Since it touches `self-hosting/.env.example`, the
pull request runs the two-node smoke and the self-hosting check.

## Guard rails

`node scripts/upstream/check.mjs` (run on every upstream sync) allows publish
rights only in the two release workflows above, and only while each keeps:
`workflow_dispatch` as its only trigger, `permissions: {}` at workflow level,
on every job `if: github.repository == 'SidekickDB/sidekick' && github.ref ==
'refs/heads/main'` and job-level permissions, and on every job that holds a
publish right its environment (`npm-release` / `image-release`). So the npm
build job cannot gain `id-token: write` without the check failing. Even in these
files, repository secrets and any other write permission still fail, and
calling `sidekick-release-npm.mjs` with anything but `plan` or `pack` from any
other workflow fails.
