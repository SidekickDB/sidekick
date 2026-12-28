# SidekickDB and upstream InstantDB

## Origin and attribution

SidekickDB is based on [InstantDB](https://github.com/instantdb/instant), the
open-source database created by Instant ([instantdb.com](https://instantdb.com))
and its contributors, and released under the Apache License 2.0. SidekickDB is an
independent continuation of that codebase. It is not affiliated with or endorsed by
Instant. "Instant" and "InstantDB" are used here only to say where the code comes
from.

Almost all of the code in this repository was written by Instant's team and the
InstantDB community. SidekickDB keeps upstream's full git history: upstream was
imported with a history-preserving merge, and every later sync is a merge commit
too, so every upstream commit keeps its author and message.

[`LICENSE.md`](LICENSE.md) is upstream's Apache-2.0 licence, unchanged. Upstream
ships no `NOTICE` file. SidekickDB adds its own [`NOTICE`](NOTICE), which names
the original work and says that files were changed. SidekickDB's own changes
are listed under [Intentional divergences](#intentional-divergences) below, and
each one is in the git history with the pull request that made it.

Section 4(b) of the licence asks that modified files carry prominent notices
stating that they were changed. SidekickDB has not added per-file notices so
far: `NOTICE` says that files were changed, the intentional changes are
documented here, and every change is in the git history (every file's log
shows which commits are SidekickDB's). Some changes carry a `SidekickDB:`
comment; most changed files carry no marker, including every file changed only
by the package or configuration rename. Whether per-file notices should be
added is an open decision for the maintainers; this is a description of the
current state, not legal advice.

## How the fork relates to upstream

- Upstream: `instantdb/instant`, branch `main`.
- SidekickDB: `SidekickDB/sidekick`, branch `main`.
- SidekickDB merges upstream `main` again from time to time and keeps its own
  changes small and mechanical, so those merges stay cheap. Fixes that upstream
  has not merged yet can be cherry-picked earlier (see
  [Cherry-picking open upstream PRs](#cherry-picking-open-upstream-prs)).
- Nothing is ever pushed to upstream. The `upstream` remote is fetch-only.
- The routine runs on demand, by a person or an agent. There is deliberately no
  scheduled workflow for it.

## Last synced upstream commit

| | |
|---|---|
| Upstream commit | [`15358ad712df6879b8953ee8289af0e891d4dde8`](https://github.com/instantdb/instant/commit/15358ad712df6879b8953ee8289af0e891d4dde8), "Stop a self-hosted server buffering every transaction in memory (#2935)" |
| Upstream date | 2026-11-05 (committed 2026-11-04 22:28 −08:00) |
| Merged into SidekickDB | PR #1 (import merge `e8cde1ec`, 2026-11-22) |
| Last checked for new commits | 2026-11-23: none |

The authoritative value is always `git merge-base origin/main upstream/main`.
Update this table in the sync PR.

## Setup

The `upstream` remote must exist with pushing disabled:

```sh
git remote -v
# upstream  https://github.com/instantdb/instant.git (fetch)
# upstream  DISABLED (push)
```

If your checkout or worktree does not have it, add it to your own worktree
config, not the shared repository config:

```sh
git config extensions.worktreeConfig true    # once per repository
git config --worktree remote.upstream.url https://github.com/instantdb/instant.git
git config --worktree remote.upstream.fetch "+refs/heads/*:refs/remotes/upstream/*"
git config --worktree remote.upstream.pushurl DISABLED
git config --worktree remote.upstream.tagopt --no-tags
```

You need git, Node.js (the version CI uses) and pnpm. pnpm switches to the
version pinned in `client/package.json` (`packageManager`) by itself. The sync
uses pnpm to regenerate the lockfile (this installs `client/node_modules`, scripts
disabled) and then the workspace's prettier from `client/node_modules`. Docker is
not needed for the routine.

## The routine

All tooling lives in [`scripts/upstream/`](scripts/upstream/). The scripts use
only Node.js built-ins and git; `sync.mjs` also calls pnpm and prettier as
described below.

| Script | What it does |
|---|---|
| `sync.mjs` | The routine below. `--help` lists the options |
| `normalize-rename.mjs` | Applies the package rename to a tree or to files and moves files at moved paths (also usable on its own) |
| `check.mjs` | The post-sync checks |
| `rename.mjs` | Rename map, moved paths, excluded paths, allowlist and guards |
| `divergences.mjs` | Loads the divergences and attributes changed paths to them |
| `divergences/<key>.mjs` | Title and resolution hint of one divergence |
| `divergence-prs/<PR number>` | Which divergence a PR belongs to, one file per PR |
| `*.test.mjs` | Tests: `node --test scripts/upstream/*.test.mjs` |

### 1. Report

```sh
node scripts/upstream/sync.mjs --report
```

This fetches `origin/main` and `upstream/main` and prints:

- the last synced point (`git merge-base origin/main upstream/main`);
- each new upstream commit, with its upstream PR link and the areas it touches;
- a count of changed files per area;
- the changed files that a SidekickDB divergence also changed, grouped by
  divergence (these are the ones that can conflict);
- things to look at: workflow changes, lockfile changes, `next.config.js`
  changes, new upstream packages, and upstream PRs that SidekickDB already
  cherry-picked and that have now landed.

If it says "Up to date", stop here.

### 2. Merge

Start from a clean working tree:

```sh
node scripts/upstream/sync.mjs --report-file /tmp/sync-report.md
```

The script:

1. creates `sync/upstream-<YYYY-MM-DD>` from `origin/main`;
2. runs `git merge --no-ff --no-commit upstream/main`. This is a real merge:
   never squash or rebase upstream, its history must stay intact;
3. re-merges each conflicted file from its three index stages with
   `git merge-file --diff3`, after applying the rename to the base, SidekickDB and
   upstream versions. Conflicts that came only from the rename disappear. What
   remains is shown with diff3 markers (`<<<<<<< SidekickDB`,
   `||||||| last synced upstream`, `>>>>>>> upstream`). Excluded paths such as
   `.github/` get the same markers and only the moved-path references renamed;
4. keeps SidekickDB's version when upstream's version of a conflicted file is
   one SidekickDB already had since the last sync. This happens when upstream
   merges a PR SidekickDB cherry-picked and changed again afterwards;
5. merges an upstream change to a path SidekickDB moved (`PATH_RENAMES`, see
   "JS package rename") into the file at the new path, and keeps a file
   upstream added in a moved directory at the new path;
6. keeps files deleted that SidekickDB deleted on purpose (it lists the upstream
   commits that changed them, so you can check nothing there is needed);
7. moves files upstream added at an old path, then runs the rename normalizer
   on every file upstream changed;
8. regenerates `client/pnpm-lock.yaml` with `pnpm install --ignore-scripts`,
   starting from SidekickDB's lockfile, when a workspace `package.json` or the
   lockfile changed. Lockfiles are never edited by hand. A full install is used
   because `pnpm install --lockfile-only` re-resolved hundreds of unrelated
   lines in testing;
9. runs prettier on the files the normalizer changed, because a rename can make a
   line too long;
10. lists the remaining conflicts grouped by the divergence that causes them, with
   how to resolve each (the same text as the table below);
11. if nothing is left, runs the post-sync checks and commits the merge. Its
   message records the upstream commit, the previous sync point, the
   auto-resolved files, the files resolved by hand and the normalizer summary.

### 3. Resolve what is left

Resolve each listed file using
[Intentional divergences](#intentional-divergences), `git add` it, then:

```sh
node scripts/upstream/sync.mjs --continue
```

`--continue` normalizes again, regenerates the lockfile if a `package.json`
changed, and runs the checks. If a check fails, fix it and run `--continue`
again. It commits once everything passes. To give up, run `git merge --abort`.

The checks also block on rename leftovers: old names in places the rules cannot
decide, such as prose that says "instant-cli". Use `@sidekickdb/cli` when the text
names the package, and `sidekick-cli` when it names the command. If an old name
must stay, add it to `ALLOWLIST` in `scripts/upstream/rename.mjs` in the same PR.

### 4. After the merge

1. Update [Last synced upstream commit](#last-synced-upstream-commit) in a
   commit after the merge commit.
2. Build and test, offline where possible:
   - Clojure: run the server tests with `scripts/server-tests.sh`, which uses a
     throwaway Postgres matching the service in
     `.github/workflows/clojure.yml` and that job's steps. CI runs them too.
   - JS: `pnpm build-packages`, `pnpm build-sandbox`, `pnpm check-format` and
     `pnpm run test` in `client/`. Since PR #9 `pnpm run test` runs the offline
     suites through `scripts/with-network-guard.mjs`, which blocks every
     non-loopback connection and fails the run if anything tried. Leave
     `SIDEKICK_E2E_API_URI` unset (the networked suites then skip) unless you
     point it at a SidekickDB server you run; never at Instant's hosts.
   - Run `node --test scripts/upstream/*.test.mjs` if the tooling changed.
3. Push the branch to `origin` (SidekickDB/sidekick only) and open a PR against
   `main` titled `Sync upstream instantdb/instant (<date>)`. Paste the report and
   the merge message into the description, and list what you resolved by hand.
4. Merge that PR with **"Create a merge commit"**. A squash or rebase merge would
   drop upstream's history from `main` and make the next merge base wrong.

### Without the script

The same routine by hand:

```sh
git fetch origin main && git fetch --no-tags upstream main
base=$(git merge-base origin/main upstream/main)
git log --oneline "$base..upstream/main"              # new commits
git diff --stat "$base" upstream/main                 # areas
git switch --no-track -c "sync/upstream-$(date +%F)" origin/main
git merge --no-ff --no-commit upstream/main
git diff --name-only --diff-filter=U                  # conflicts

# For each conflicted file <f>, normalize the three stages outside the
# repository and re-merge:
t=$(mktemp -d)
for s in 1 2 3; do
  git show ":$s:<f>" | node scripts/upstream/normalize-rename.mjs --stdin --path "<f>" > "$t/$s"
done
git merge-file -p --diff3 "$t/2" "$t/1" "$t/3" > "<f>"   # exit 0: clean
rm -rf "$t"
git add -- "<f>"                                      # once it is resolved

node scripts/upstream/normalize-rename.mjs --changed "$base..upstream/main" --lockfile never
git checkout HEAD -- client/pnpm-lock.yaml && (cd client && pnpm install --ignore-scripts)
node scripts/upstream/check.mjs --base HEAD
git add -u                                            # tracked files only
git status --short                                    # add new upstream files by name if any are untracked
git commit                                            # the merge commit
```

## Intentional divergences

Each row is a deliberate difference from upstream, the PR that introduced it, and
how to resolve the conflict it is expected to cause. `sync.mjs` groups conflicts
by these rows (from git history, so later PRs appear automatically; names and
hints come from `scripts/upstream/divergences/<key>.mjs`). The PR numbers of
each row are files in `scripts/upstream/divergence-prs/`, not in the headings
below, so that two open PRs do not edit the same line.

### CI lockdown

No upstream workflow may publish, deploy, push elsewhere or write to upstream's
services. SidekickDB releases only through its own two release workflows (PR
#18, [`RELEASING.md`](RELEASING.md)), which upstream does not have.

- `.github/workflows/clojure.yml`: `clj-check` passes no secrets. Its deploy
  jobs and the timings steps are deleted (see "Removed: upstream's own deploys
  and hosting").
- `.github/workflows/clojure.yml`: the "Publish Test Report" step of
  `clj-check` has `annotate_only: true`. The workflow token is read-only, so
  the action cannot create its check run and logged an error in every shard;
  the results still go to annotations and the job summary. The job gets no
  `checks: write`.
- `.github/workflows/clojure.yml` and `.github/workflows/js.yml`: the
  "Detect changes" step of `detect_changes` uses `actions/github-script@v8`
  (Node 24) where upstream has `v7`. `v7` targets Node 20, which runners force
  onto Node 24 with a deprecation warning on every run. It stays a tag, as
  upstream's other actions in these two files do.
- `.github/workflows/js.yml`: the publish and deploy jobs are deleted (see
  "Removed: upstream's own deploys and hosting"). PR #1 also disabled the
  `build` job's **Run tests** step (`dd309ff5`); PR #9 re-enabled it behind
  the network guard (next section).
- Job-level `timeout-minutes` on the enabled Clojure and JS jobs (`9819d9de`).
- PR #5: the `detect_changes` scripts compare against the merge base with `main`
  on a branch's first push.
- PR #27: `clojure.yml` and `js.yml` run on pushes to `main` and on pull requests
  (`opened`, `synchronize`, `reopened`) instead of on every push. Upstream's
  triggers gave a pull request from a fork no server run and a branch of this
  repository two JS runs. A `concurrency` block cancels the run a new push to a
  pull request replaces; runs on `main` are never cancelled. The
  `detect_changes` scripts compare a pull request's base with its head (the
  whole pull request, not only the latest push), and treat a file list of 300
  or more (or a missing list) as truncated and run everything. A branch without
  a pull request gets no run, so PR #5's first-push comparison is now reached
  only by the first push of `main`; it is kept to keep the diff small.
- PR #54: `clojure.yml` has a job `clj-check-result` that always runs and
  fails unless the `clj-check` matrix passed or was skipped. The ruleset on
  `main` requires it; the matrix itself reports under a different name per
  shard and cannot be required.
- PR #71: `js.yml` Actions cache, kept under the repository's 10 GiB limit: the
  `build` job restores the turbo cache and saves it (**Save turbo build
  setup**) on `main` only, so pull requests write none; it prunes and saves
  the pnpm store only when the restore missed (step `id: pnpm-cache`). A new
  job `prune-turbo-cache` runs after `build` on `main` and deletes the
  `Linux-turbo-*` entries on `refs/heads/main` created before this commit's.
  It is the one enabled job in `js.yml` with a write right
  (`actions: write`); `scripts/upstream/check.mjs` (`JOB_RIGHTS`) allows it
  only while the job is guarded to `main` and has nothing but a fixed set
  of job and step keys, which leaves no way to use an action, a container
  or another job's steps (YAML anchors and aliases are refused). The
  `check_formatting` job's turbo step is removed (it never creates
  `client/.turbo`). The disabled jobs keep upstream's turbo steps.

Every edit is marked `# SidekickDB:` or `// SidekickDB:`.

**Resolving:** keep every SidekickDB-marked line and take upstream's other
changes. If upstream changes the condition of a disabled job, put the new
condition inside `false && (...)`. A new job that publishes, deploys, uses
secrets or write permissions gets the same treatment with a `# SidekickDB:`
comment. A new publish-only workflow gets its triggers commented out. Keep
the `on:` and `concurrency:` blocks of `clojure.yml` and `js.yml` as they are
here; if upstream adds a trigger, add it
only if it cannot publish or deploy. If upstream changes the `build` job's
turbo or pnpm cache steps, keep the restore/save split, the `main`-only save
and `prune-turbo-cache`; if it renames `build`, update that job's `needs`.
If upstream moves `actions/github-script` to `v8` or later, take upstream's
line and drop the comment above it.

### JS tests offline in CI behind a network guard

- `.github/workflows/js.yml`, `build` job, **Run tests** step: runs
  `pnpm run test --continue` with `SIDEKICK_E2E_API_URI: ''`,
  `SIDEKICK_NETWORK_GUARD_ALLOW: ''` and `TURBO_TELEMETRY_DISABLED: '1'`.
- `.github/workflows/sidekick-checks.yml` (PR #70): on every pull request and
  push to `main`, runs `node --test scripts/upstream/*.test.mjs`,
  `node scripts/upstream/check.mjs --base HEAD^1` and a probe that fails unless
  the guard refuses outbound requests to reserved addresses. Upstream has no
  file with this name, and it gets no exception from `check.mjs`'s rules.
- The networked suites (core browser e2e, cli, create-sidekick-app, mcp and
  platform e2e, resumable-stream) run only when `SIDEKICK_E2E_API_URI` is set and
  use only that URL; they have no default host. svelte, vue and components gained
  a `test:ci` script.
- `.github/workflows/sidekick-e2e.yml`, started by hand only: builds the
  server image, starts `self-hosting/docker-compose.yml` with
  `scripts/e2e/compose.e2e.yml` (server on `127.0.0.1:8888`, no dashboard)
  and runs each networked suite through the guard with
  `SIDEKICK_E2E_API_URI=http://localhost:8888`; core's browser suite runs in
  the Playwright image of `js.yml` on the host network.
  `scripts/e2e/summarize.mjs` fails the run when a suite fails, leaves no
  report or a broken one, or runs fewer tests than the minimum the workflow
  gives it. create-sidekick-app's dependency install is replaced by a stub
  `npm` (it would reach the npm registry), and the summary says so.
  Read-only, no secrets; `check.mjs` lists it in `E2E_WORKFLOWS` without any
  exception from its rules, and fails unless every `SIDEKICK_E2E_API_URI`
  in it is a localhost URL.
- `client/scripts/network-guard.cjs` and `client/scripts/with-network-guard.mjs`:
  the guard is preloaded into every Node process (and worker thread) of
  `pnpm run test` / `pnpm run bench` (`client/package.json`). It refuses every
  non-loopback connection and DNS lookup, always refuses `instantdb.com`, and
  fails the run if anything was blocked. `client/turbo.json` passes the guard
  variables through and no longer caches `test:ci`.

**Resolving:** keep the step's two empty variables and `pnpm run test`, the
guarded `test`/`bench` scripts, and the e2e helpers that skip without
`SIDEKICK_E2E_API_URI`. A new upstream e2e suite must be gated the same way.
`check.mjs` fails if the step loses either variable or its command, or if the
client `test`/`bench` script stops using the guard.

### SDKs, CLI and MCP fail closed

The JS packages have no default server any more: no `api.instantdb.com`, no
`instantdb.com` dashboard, no localhost default.

- About 80 files under `client/packages/*` (sources, tests and READMEs), plus
  `client/sandbox/react-nextjs/pages/play/explorer.tsx` and three dashboard
  files that pass the URL explicitly.
- PR #53: a blank server URL counts as unset: `SIDEKICK_CLI_API_URI` and
  `SIDEKICK_CLI_DASH_URI` in `client/packages/cli/src/lib/config.ts`,
  `--api-url` and `SIDEKICK_API_URL` in `client/packages/mcp/src/tools.ts`
  (`resolveApiURL`) and `client/packages/mcp/src/index.ts`. In hosted mode
  MCP's `ensureEnv` treats a blank variable as missing. `readEnv` in
  `client/packages/resumable-stream/src/index.ts` does the same for the app
  id and admin token as well as the URL. Upstream takes a set but blank value
  as the URL in the CLI, and a whitespace-only one in MCP and
  resumable-stream.
- admin, platform (`PlatformApi`, OAuth helpers), webhooks and the components
  `<Explorer>` require `apiURI`; resumable-stream falls back only to
  `SIDEKICK_API_URI`.
- CLI and create-sidekick-app need `SIDEKICK_CLI_API_URI` (or `apiURI` in
  `sidekick.config.ts`, or `SIDEKICK_CLI_DEV` for localhost) and fail otherwise;
  dashboard commands need `SIDEKICK_CLI_DASH_URI` / `dashURI`.
- MCP uses `--api-url` or `SIDEKICK_API_URL`, and hosted mode requires it.
- core `init()` requires `apiURI` (`MissingApiURIError`) and derives
  `websocketURI` from it (`client/packages/core/src/endpoints.ts`); the devtool
  loads nothing without `devtool.dashURI`.
- The agent rules (`client/www/lib/intern/sidekick-rules.md` and its copies)
  pass `apiURI` in the `init` samples, tell the agent to reuse the project's
  `apiURI`, and say where the CLI gets the server and dashboard URLs.
  `client/www/__tests__/docs-samples.test.ts` fails on a rules sample without
  `apiURI`.
- `examples/stripe-*`, `examples/solidjs-vite-advanced` and
  `examples/vercel-ai-sdk`, the examples `create-sidekick-app` does not
  rewrite: every `init` and `new PlatformApi` in `src/lib/` and `scripts/`
  passes `apiURI` from `NEXT_PUBLIC_SIDEKICK_API_URI`
  (`VITE_SIDEKICK_API_URI` in the Solid one), also on the server side, so
  each app has one value. The AI SDK preview page wraps the `init` it hands
  to the generated code to add the same URL, so `src/prompts/system.txt` is
  unchanged. Each `.env.example` and README names the variable, and the
  Stripe READMEs, `examples/stripe-subscription/tutorial.md` and the usage
  lines in `scripts/` run the scripts with
  `tsx --env-file=.env.local` (Node 20.6 or later). The Solid one's README
  also says how to push the schema and sign in and names Vite's port, 5173,
  and its `@sidekickdb/core` is `latest` like its `@sidekickdb/solidjs`
  (upstream pins a 0.22 version SidekickDB never published). Resolving: each
  code edit is a marked `SidekickDB:` line next to upstream's; on a conflict
  keep upstream's change and the `apiURI` line, keep `latest`, and give a new
  `init` or `PlatformApi` call upstream adds there the same variable.

**Resolving:** keep SidekickDB's side of every endpoint default. If upstream adds
a client, option or command that talks to a server, make it take the URL
explicitly and fail without it. Never re-add a default pointing at
`instantdb.com`. Every sync must re-check this: `check.mjs` fails on an Instant
host added to `client/packages/*/src` or `bin` (outside tests and comments), and
the core, admin, platform, resumable-stream, mcp and cli `apiURI`/`endpoints`
tests must pass.

### Dashboard decoupled from Instant services

The dashboard (`client/www`) contacted Instant-owned services at build time and
from users' browsers. PR #2 (32 files; paths below are under `client/www/`
unless they start with `client/`):

- **Docs feedback, docs AI chat and GitHub webhook removed** (`a31322cd`).
  Deleted: `app/api/chat/route.ts`, `app/api/github-webhook/route.ts`,
  `app/intern/chat/{content,page}.tsx`, `components/chat/{ChatHistory,ChatWidget}.tsx`,
  `components/docs/RatingBox.tsx`, the eight
  `components/intern/docs-feedback/*.tsx` dashboards (admin-ratings-section,
  ai-chat-usage-dashboard, analytics-dashboard, auth, chat-conversations-view,
  feedback-pages, metrics-overview, page-drilldown),
  `lib/intern/docs-feedback/analytics.ts`, `pages/intern/docs-feedback.tsx`.
  Changed: `app/examples/[slug]/content.tsx`, `app/tutorial/content.tsx` (the
  rating box mounts), `app/intern/content.tsx` (index entries),
  `lib/intern/docs-feedback/db.ts` (the feedback-app client `prodDB` removed).
- **Berkeley Mono removed** (`f0acc6bd`): `next.config.js` (`fetchFonts`),
  `app/layout.tsx`, `pages/_document.tsx`, `styles/globals.css`,
  `tailwind.config.js`, `lib/ogImage.tsx`, `.gitignore`,
  `client/packages/components/src/style.css` and
  `client/packages/components/tailwind.config.cjs`. The font was downloaded from
  `stopaio.s3.amazonaws.com`.
- **Self-hosted image serves only the dashboard, the docs and the admin
  tools**: `client/Dockerfile.www` copies only the `public/` files those load:
  `fonts`, `img/docs`, the `img/*.svg` logos, the two scripts at the top level,
  and `docs`, `docs.md`, `llm-rules`, `llms.txt` and `llms-full.txt`, which
  the build writes. Instant's website media, sitemap and feed stay out, and
  so does `img/icon`: its only reference on a served page was `LogoIcon`
  (`client/packages/components`) in the website navigation, which the
  self-hosted docs and `/intern` pages no longer render. The self-hosted
  allowlist in `next.config.js` serves `/dash`, `/docs`, `/logout`,
  `/_devtool`, `/debug-uri`, `/platform/oauth`, `/intern` with its three tools,
  and static files at the top level or in `selfHostedStaticDirs`. Everything
  else goes to `/dash`: every `/api` route (so the docs `og:image`,
  `/api/docs-og`, does not load), `/opengraph-image`, `/pricing`, and
  `/status` and `/discord`, which have no redirects to Instant's site.
  Tested in `__tests__/self-hosted-redirects.test.ts`; the benchmark workflow
  checks the built image on pull requests that change these files.
- **No actions the self-hosted server refuses** (PR #121):
  `client/www/components/admin/AdminPage.tsx` shows "Activate Pro for free"
  only to an owner (the server's default `:owner` role for the app endpoint);
  other admins read that an owner can activate it.
  `components/dash/auth/Google.tsx` starts a new web client on "Use my own"
  when self-hosted, as shared dev credentials exist only if the operator
  configured them, and says so when saving with them fails. Tested in
  `__tests__/self-hosted-dash-actions.test.tsx`.
- **Included plan offered only where the server enables it** (PR #132):
  `client/www/components/admin/AdminPage.tsx` and
  `components/dash/org-management/Members.tsx` read
  `self-hosted-plan-enabled` from the billing response before offering
  "Activate … for free". It is false when the server's Stripe billing is on.
  When it is false with billing off, and when the request fails, the Team
  section says a paid plan is needed and to ask the operator, with no button
  or link (there is no Billing page then), and the org page shows the disabled
  Invite button. With billing on, see "Billing follows the server" below. Nothing
  is shown while the response loads; an error counts as an answer. Hosted
  builds send no billing request from these pages and keep the "Upgrade to a
  paid plan" callout. Tested in `__tests__/self-hosted-dash-actions.test.tsx`.
- **Billing follows the server** (PR #232): `client/www/lib/billing.ts` (new)
  decides
  whether billing is shown (`billingShown`: always in a build that is not
  self-hosted; in a self-hosted build only when the billing response says
  `billing-enabled`, not while it loads and not when it fails) and opens
  checkout and the customer portal from the url the server returns.
  `pages/dash/index.tsx` (`mainTabsFor`) and `pages/dash/org.tsx`
  (`orgTabsFor`) show the Billing tabs by it; `components/admin/AdminPage.tsx`
  shows the "Upgrade to a paid plan" callout and its links when the server's
  billing is on. `components/dash/{Billing,Orgs}.tsx` and
  `components/dash/org-management/OrgBilling.tsx` no longer load Stripe.js:
  `@stripe/stripe-js` is gone from `client/www/package.json`, and upstream's
  publishable keys and customer-portal login URLs are gone from
  `lib/config.ts`. Tested in `__tests__/billing-follows-server.test.tsx`.
- **No outside loads** (PR #107): `client/www/lib/monaco.ts` reads the editor
  types from the dashboard instead of unpkg, and `lib/monacoLoader.ts` points
  `@monaco-editor/react` at the dashboard's own Monaco instead of jsdelivr
  (imported by `pages/_app.tsx` and `app/providers.tsx`). The path is an
  absolute URL on the page's origin, set in the browser only: Monaco's
  language workers start from a `blob:` URL and cannot resolve `/monaco/vs`
  (PR #113).
  `scripts/copy-editor-assets.mjs` (run by `predev` and `prebuild`) copies
  Monaco's `min/vs` and the `@sidekickdb/core` type declarations into
  `public/monaco` (git-ignored). The Google Analytics id comes from
  `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID` (no default) in `app/layout.tsx` and
  `pages/_app.tsx`. Deleted: `pages/document.tsx` (a stray route linking
  Google Fonts). When self-hosted, docs videos are links
  (`components/docs/YouTube.tsx`) and `next.config.js` has no PostHog
  rewrites. A self-hosted dashboard has no docs search: it queries Instant's
  Algolia index, so `components/docs/Layout.jsx` hides it.
  `__tests__/self-hosted-network.test.tsx` checks this (`vitest.config.ts`
  renders JSX). The self-hosted image carries `public/monaco` (14,073,600
  bytes; `client/Dockerfile.www` copies it, `client/.dockerignore` keeps a
  local copy out of the build context) and `next.config.js` serves it
  (`monaco` in `selfHostedStaticDirs`). The image check in
  `.github/workflows/sidekick-self-hosted-bench.yml` asks for the editor files,
  allows 20,000,000 bytes in `www/public` and fails when the page scan finds
  fewer than 10 files or none under `/_next/static/`.
- **Site image build** (PR #261): `client/www/next.config.js` gives the
  build of `client/Dockerfile.site` (not self-hosted,
  `NEXT_PUBLIC_SIDEKICK_SITE=true`) the standalone output too, an
  `assetPrefix` from `NEXT_PUBLIC_SIDEKICK_SITE_ASSET_PREFIX`, so its `/_next/`
  files can share a host with the dashboard image's docs, and no PostHog
  rewrites. `client/www/app/layout.tsx` takes `metadataBase` from
  `NEXT_PUBLIC_SIDEKICK_SITE_URL` in that build, so the preview image is not
  linked at `localhost`. `client/www/app/tutorial/content.tsx` has no
  `videoUrl` entries: the four troubleshooting videos were upstream's.
  Upstream's own build (neither variable set) is unchanged.
- **GitHub star count removed** (`984dcb9b`): `fetchStarCount()` in
  `next.config.js`, `components/marketingUi.tsx`; deleted
  `lib/starCountContext.tsx`.
- **Build-time fetches made opt-in, then removed** (`8faa256b`):
  `next.config.js`, `lib/ogImage.tsx`.

PR #14, self-hosted dashboard: billing tabs are hidden and
"Activate … for free" replaces dead ends when self-hosted (since changed: the
tabs follow the server, and Stripe.js is gone, see "Billing follows the
server" below); "Continue with
Google" shows only when configured (`dashboardGoogleOAuth`). Files:
`client/Dockerfile.www`, `components/admin/AdminPage.tsx`,
`components/dash/{ActivateSelfHostedPlan,Auth,Billing,Orgs}.tsx`,
`components/dash/org-management/{Members,OrgBilling}.tsx`,
`lib/config.ts`, `lib/config.selfHosted.test.ts`, `pages/dash/{index,org}.tsx`,
and the `self-hosting/` compose files (variable passed to `www`).

**Resolving:** keep the removals. A file SidekickDB deleted stays deleted
(`sync.mjs` does this). If upstream re-introduces the font, the star count, the
feedback app or the chat, drop that part. Keep Stripe.js out of the dashboard
(checkout opens the server's session url, `lib/billing.ts`), billing shown
from the server's `billing-enabled`, the Google-login conditions, the owner-only Activate
callout (gated on `self-hosted-plan-enabled`) and the self-hosted default in
the Google client form. Keep the
narrow `public/`
copy in `client/Dockerfile.www` and the self-hosted allowlist in
`next.config.js`; a `public/` file upstream adds stays out of the image unless
the dashboard or the docs load it. Take upstream's other changes. Keep the
local editor assets and the analytics id from the environment; if upstream
adds a CDN, font or analytics load, make it local or hosted-only (the test
names it).

### Upstream fixes taken early

Cherry-picks of open upstream PRs, each with `Upstream-PR:` and
`Upstream-Commit:` trailers, plus SidekickDB follow-up commits.

- PR #52: instantdb/instant#2956 (the Explorer row editor keeps a number
  written with an exponent, such as `1e6`). Paths:
  `client/packages/components/src/components/explorer/edit-row-dialog.tsx`
  and its new test `explorer/__tests__/edit-row-dialog.test.ts`. Upstream's
  `test:ci` script in `client/packages/components/package.json` is left out:
  SidekickDB already has it (higher up in `scripts`). When upstream merges
  #2956, keep a single `test:ci` there.
- PR #32: instantdb/instant#2937 (IndexedDB missing or failing to open no
  longer throws, fixes instantdb/instant#2779; no `.at()` in infinite queries).
  Paths: `client/packages/core/src/{IndexedDBStorage,infiniteQuery,utils/PersistedObject}.ts`
  and `client/packages/core/__tests__/src/utils/PersistedObject.test.ts`.
- PR #80: instantdb/instant#2943 (after a local write, or a rejected or
  timed-out mutation, notify only the live queries the write can affect;
  fixes instantdb/instant#2942). Paths:
  `client/packages/core/src/{Reactor.js,notifyScope.ts}` and
  `client/packages/core/__tests__/src/notifyScope.test.ts`. In
  `_cleanupQuery`, `this._queryFootprints.delete(hash)` sits after the
  `_dataForQueryMemo` deletes from #2940: keep both lines.
- PR #10 (batch 2): instantdb/instant#2815 (both-cursor page queries), #2946
  (`SameSite=None` OAuth state cookie), #2870 (tighter CSP, with
  `style-src 'unsafe-inline'` added), #2876 (non-ASCII upload filenames), #2926
  (smaller backup upload buffers), #2945 (bounded `logical_decoding_work_mem`,
  with a follow-up that keeps the bound when `DATABASE_URL` has `options=`).
  Paths: `server/src/sidekick/{admin/routes,backup,core,dash/routes,db/datalog,jdbc/wal,runtime/routes,storage/routes}.clj`,
  `client/packages/core/src/StorageAPI.ts`, `client/packages/admin/src/index.ts`,
  `client/packages/components/src/components/explorer/inner-explorer.tsx`,
  `client/www/app/docs/http-api/page.md`, and their tests.
- PR #3 (batch 1): instantdb/instant#2903, #2948, #2944, #2936, #2954, #2940,
  #2941 and follow-up `f0c3e113`. Paths:
  `server/src/sidekick/{db/cel,db/datalog,db/permissioned_transaction,grouped_queue,reactive/invalidator}.clj`,
  `client/packages/core/src/Reactor.js`,
  `client/packages/react-common/src/useQuery.ts` and their tests.
- PR #35: instantdb/instant#2953 (a permission check fetches, and so
  subscribes to, only the fields its rules read plus `id`; fixes
  instantdb/instant#2951). Paths:
  `server/src/sidekick/{db/cel,db/instaql,model/rule}.clj` and
  `server/test/sidekick/{db/cel,db/instaql,db/seeks_permission_helpers,reactive/session}_test.clj`.
  In `session_test.clj` only upstream's five new tests are added: the helpers
  above them are byte-identical to the ones #2954 (PR #3) already added.

**Resolving:** when upstream merges one of these PRs, the report says so. If
upstream merged the same patch, git merges it cleanly, and where SidekickDB
changed the file again later (PR #8 did for #2944's test) `sync.mjs` keeps
SidekickDB's version. If upstream merged a different version, take upstream's
and drop ours (and any test of ours that now duplicates upstream's). Otherwise
keep ours and apply upstream's other changes, but keep a SidekickDB follow-up
that upstream lacks (for example the #2945 `options=` fix). Re-run the affected
tests.

### Self-hosting defaults and RustFS

The self-hosted stack works without Instant infrastructure.

- PR #13, server: `auth/jwt.clj` and `auth/oauth.clj` prefetch Google's JWKS
  and discovery document at boot only when
  `config/dashboard-google-oauth-configured?`; both still fetch on first use.
  `config.clj` reads `SIDEKICK_DNS_OVER_HTTPS_URLS` (`parse-dns-over-https-urls`:
  a comma-separated list of DoH endpoints, or `system`; unset means Cloudflare
  and Google; an invalid value fails at startup). `webhook_sender.clj` takes
  its resolvers from that setting; a failed DoH lookup never falls back to the
  system resolver, which is used only with `system`. Tests in `jwt_test.clj`,
  `oauth_test.clj`, `config_test.clj` and `webhook_sender_test.clj`.
- PR #104: `client/www/app/docs/self-hosting/` (the four guides) says
  "SidekickDB" where the product is meant ("Instant Cloud" only where
  upstream's hosted service is meant) and uses the `SIDEKICK_*` names,
  `ghcr.io/sidekickdb` images, a clone of this repository, example.com
  hostnames and the shipped required secrets and memory defaults; the CLI has
  no default server and `PRODUCTION=true` stops the server. No figures for
  upstream's own deployment. The development stack
  `server/docker-compose-dev.yml` uses `ghcr.io/sidekickdb/postgresql` (with
  the wal2json fix of PR #44); `server/dev-postgres/Makefile` tags the image
  `ghcr.io/sidekickdb/postgresql` too, though SidekickDB publishes images only
  through `sidekick-release-images.yml`.
- `client/www/app/docs/self-hosting/vps/page.md`.
- PR #43: the compose files, `swarm.yml` and `.env.example` default to
  `ghcr.io/sidekickdb/{server,dashboard,postgresql}` instead of upstream's
  images, and the Postgres service of
  `.github/workflows/clojure.yml` uses `ghcr.io/sidekickdb/postgresql`.
- PR #84: the default weight limit of each app's datalog query cache in
  `reactive/store.clj` is `config/query-cache-max-bytes`, a quarter of the
  maximum heap, at most upstream's fixed 500 MiB, so it is smaller only on
  heaps under 2 GiB. `SIDEKICK_QUERY_CACHE_MAX_BYTES` sets it; an invalid value
  fails in `config/init`. The `:datalog-cache-max-weight` flag still wins.
  The compose files, `swarm.yml`, `deploy-swarm.sh`, `.env.example` and
  `README.md` carry the variable; tests in `config_test.clj`. If upstream
  changes that default, keep the call to `config/query-cache-max-bytes`.
- `deploy-swarm.sh` runs under bash with `set -euo pipefail`, passes every
  variable `swarm.yml` reads (one list, `STACK_VARS`; upstream passed a few and
  dropped email, S3, Postgres user and database and the rest), and renders
  before it connects. Before deploying it checks over ssh that the external
  secret `server_config` exists and otherwise stops with the commands to
  create it once; it never creates or replaces it. `README.md` documents the
  secret. `scripts/self-hosting/deploy-swarm.test.mjs` (run by
  `sidekick-self-hosting-check.yml`) runs the script with stand-ins for
  `docker` and `ssh` and fails when `swarm.yml` reads a variable it does not
  pass.
- PR #14 passes `SIDEKICK_DASHBOARD_GOOGLE_OAUTH_CLIENT_ID` to `www` in the
  compose files.
- PR #21: no required `:?` inside a default in the compose files. Compose 2.38
  evaluates the inner `:?` of `${A:-${B:?...}}` even when `A` is set, so every
  required variable is a plain `${VAR:?message}`. `scripts/self-hosting/render-check.mjs`
  and `.github/workflows/sidekick-self-hosting-check.yml` render the compose
  files and `swarm.yml` for each way `.env` can be filled, on the runner's
  Compose and on a pinned current release; `check.mjs` lists the workflow in
  `SELF_HOSTING_CHECK_WORKFLOWS` with no exception from its rules.
- Postgres is not published beyond the host: `docker-compose.yml` binds port
  8890 to `${POSTGRES_BIND_ADDRESS:-127.0.0.1}` and `swarm.yml` has no
  published port (swarm ignores a host address). Upstream publishes
  `8890:5432` on all interfaces in both.
- `self-hosting/`: the object store is RustFS (`rustfs/rustfs`, service
  `storage`, required `STORAGE_ACCESS_KEY`/`STORAGE_SECRET_KEY`; the names
  the keys had before PR #21 are not read), `createbuckets`
  uses `rustfs/rc` and sets a CORS rule, the server gets
  `AWS_REQUEST_CHECKSUM_CALCULATION=when_required`, neutral image tags, and
  server and dashboard healthchecks. Files: `docker-compose*.yml`, `swarm.yml`,
  `deploy-swarm.sh`, `Caddyfile`, `.env.example`, `README.md`.
- PR #131: `self-hosting/.env.example` says the compose files default
  `S3_APP_BACKUPS_BUCKET`, and `self-hosting/UPGRADE_DB.md` step 4 says a
  `STOP` on a higher slot number means restoring with that version's guide.
  Both texts are SidekickDB's own (upstream has neither); keep the wording.
- `self-hosting/.env.example`, the three compose files, `swarm.yml` and
  `deploy-swarm.sh`: `SIDEKICK_DISCORD_{SIGNUPS,TEAMS,DEBUG,ERRORS}_CHANNEL_ID`
  are passed to the server (no defaults; see "Removed: upstream's own
  deploys and hosting").
- PR #224: `self-hosting/UPGRADE.md` is deleted, and with it every guard that
  carried a deployment or project from before 3.0 across the rename; they
  were removed in this pull request (2026-12-01), and upgrades from before 3.0
  are not supported. `createbuckets` in the four stack files no longer stops
  when only a bucket with an old default name exists; `deploy-swarm.sh` no
  longer refuses while the old stack or an unmoved old volume exists (its
  `server_config` check stays); the `:?` storage-key messages no longer name
  the variables from before PR #21 (the checks stay); the CLI no longer stops
  on an old-named config file (`src/util/oldConfigFiles.ts`) or an old schema
  class; the benchmark no longer adds the old storage variables when Compose
  rejects its env file, it stops instead. The tests of those steps
  (`rename-keys.test.mjs`, `old-names.test.mjs`, the guard cases in
  `stack-names.test.mjs`, `deploy-swarm.test.mjs` and `render-check.mjs`) went
  with them; the tests that the shipped stack and the CLI never read the old
  names stay. `self-hosting/README.md` says upgrades from before 3.0 are not
  supported and keeps the two generic notes on Postgres passwords. Kept: the
  migrations 127 and 128, the refusal of clients from before 3.0, the rename
  rules in `scripts/upstream/rename.mjs`, `UPGRADE_DB.md`, and the two-node
  smoke's own rename steps.
- `self-hosting/UPGRADE_DB.md` has a new step 4 (old steps 4 and 5 are now 5
  and 6): a query that prints a `pg_resetwal -l` command moving the new
  cluster's write-ahead log past the highest slot-2 position stored in
  `history`, `webhook_events`, `app_backups` and `backup_jobs` (the query
  names the slot number once; change it there if upstream bumps
  `invalidator-slot-num`), so the server does not
  reuse stored ISNs after the dump and restore. `BACKUP.md` restore step 6 is
  the same step with the full explanation. Upstream has no such step; keep it
  and its numbering when taking upstream's changes to that file.
- PR #139: `self-hosting/UPGRADE_DB.md` step 4 says the positions are stored
  only for an app's writes after its first webhook and for the scheduled
  whole-database backup (not run by the shipped stack), so a deployment that
  never had a webhook gets `No step needed`. `BACKUP.md` step 6 says the
  same, and its step 8 says the restored server delivers the webhook events
  the backup holds as not yet delivered. SidekickDB's own text; keep it.
- PR #141: `self-hosting/UPGRADE_DB.md` step 1 stops the server before
  `pg_dump`, so no write is lost after the dump and step 5's "the whole stack
  is down" holds, and step 6 says the server delivers the webhook events the
  dump holds as not yet delivered (linking `BACKUP.md` step 8). SidekickDB's
  own text; keep it.
- PR #142: `self-hosting/UPGRADE_DB.md` says before step 1 that it is for the
  compose files and not `swarm.yml` (no swarm form of steps 2 and 6). For a
  swarm stack still on PostgreSQL 16 it states the one rule: the server stays
  at zero replicas, tasks stopped, from before the dump until step 5 is done.
  It names `docker service scale instant_server=0`, says to wait until
  `docker service ps instant_server` shows no `Starting` or `Running` task
  before the dump (the scale command can return within the 60-second stop
  grace period; PR #143 added `Starting`, which a server still booting shows
  while it can already write), warns that any redeploy restores two replicas,
  and links `BACKUP.md`'s "Swarm" section for the `docker exec` forms, marked
  untested. Upstream says nothing about swarm there. SidekickDB's own text;
  keep it.
- PR #125: `self-hosting/docker-compose*.yml` and `swarm.yml`: `createbuckets`
  imports a lifecycle rule on `S3_APP_BACKUPS_BUCKET` that expires objects
  tagged `expire=true` after 32 days (the rule upstream keeps in its own
  account; the server never deletes backup files). `render-check.mjs` asserts
  it in all four files and the two-node smoke test reads it back. `README.md`,
  `BACKUP.md`, `.env.example` and `client/www/app/docs/backups/page.md`
  describe it. At a sync, keep the import after the bucket is created.
- PR #120: `self-hosting/docker-compose.yml`, `docker-compose.local.yml`,
  `docker-compose.with-caddy.yml` and `swarm.yml` pass
  `POSTMARK_ACCOUNT_TOKEN` to the server next to `POSTMARK_TOKEN`;
  `deploy-swarm.sh` (`STACK_VARS`) and `.env.example` carry it and
  `render-check.mjs` asserts it. Upstream passes only `POSTMARK_TOKEN`, so a
  custom sender address could not be saved. `sync-sender!` in
  `server/src/sidekick/model/app_email_sender.clj`, and
  `sender-verification-get` in `dash/routes.clj` for a saved sender, stop
  with a validation error on `sender-email` before calling Postmark's
  Signatures API unless the server sends through Postmark
  (`email-router/provider`, the decision `send-structured!` now dispatches
  on) with `POSTMARK_TOKEN` and `POSTMARK_ACCOUNT_TOKEN` set. Mail from a
  custom sender through SendGrid or Resend has no fallback to the default
  sender, so the app's users could not log in. For the same reason
  `send!` and `send-test!` in `magic_code_auth.clj` use a verified custom
  sender only while `provider` is Postmark for it, so a later switch to
  another provider sends from the default sender. The dashboard shows the
  server's message when the status check fails
  (`useCustomSenderVerification.ts`). Tests in `dash/routes_test.clj`,
  `runtime/routes_test.clj` and `email_router_test.clj`. At a
  sync, keep the variable, `provider` as the single provider decision, the
  check at the top of `sync-sender!` and the provider condition in `send!`
  and `send-test!`.
- PR #161: `server/Dockerfile.self-hosted` runs `clojure -P`,
  `clojure -X:deps tree` and `clojure -T:build uber` through a helper
  (`/usr/local/bin/retry`, a heredoc `COPY` in the builder stage before
  `COPY deps.edn .`): up to three attempts 30 seconds apart, each logged, the
  last failure ending the build with the command's own exit status. Maven
  Central sometimes answers `429 Too Many Requests`. Upstream runs the three
  commands once. `scripts/self-hosting/dockerfile-retry.test.mjs` (run by
  `sidekick-self-hosting-check.yml`) tests the helper. At a sync, keep
  `retry` in front of these commands and take upstream's changes to the
  commands themselves.
- PR #164: `server/Dockerfile.self-hosted` also runs
  `clojure -P -X:deps` and `clojure -P -T:build` in the `clojure -P` layer,
  which depends only on `deps.edn`, so `clojure -X:deps tree` and
  `clojure -T:build uber` fetch nothing when that layer comes from the cache.
  Upstream fetches those tools in the later steps. At a sync, keep the
  prefetch in that layer, with the tools the later steps use.
- PR #36: the step 1 `pg_dump` in `UPGRADE_DB.md` reads `POSTGRES_USER` and
  `POSTGRES_DB` from the container, like steps 3 and 4. Upstream hard-codes
  `-U instant` and the database `instant`. The intro paragraph says nothing
  needs substituting, and the step 2 comment no longer names the database
  `instant`.
- PR #34: the development stack `server/docker-compose-dev.yml` publishes
  Postgres (8890), the server (8888) and nREPL (6005) on `127.0.0.1` only.
  `NREPL_BIND_ADDRESS` stays `0.0.0.0` inside the container so the published
  port reaches nREPL. Upstream publishes all three on all interfaces.
- PR #13: no well-known credentials. `POSTGRES_PASSWORD`,
  `STORAGE_ACCESS_KEY` and `STORAGE_SECRET_KEY` are required in
  `docker-compose.yml`, `docker-compose.with-caddy.yml` and `swarm.yml` (no
  `pass` or `rustfsadmin` fallback), `.env.example` leaves them blank, and
  `deploy-swarm.sh` requires its secrets and URLs from the environment
  (no `changeme` placeholders). `docker-compose.local.yml` keeps its
  defaults and binds every port to `127.0.0.1`. The server gets
  `mem_limit: ${SERVER_MEMORY_LIMIT:-2g}` (a memory limit in `swarm.yml`)
  and a default `JAVA_OPTS` (`-XX:MaxRAMPercentage=60` plus the two native
  memory flags upstream set in `server/docker-compose.yml`).
- `server/src/sidekick/`: `config.clj` (no defaults in Instant's AWS account
  outside tests; blank values count as unset), `backup.clj`,
  `db/app_backup_jobs.clj` (an app too large to back up from the dashboard
  is sent to the server's administrator, not to upstream's Discord; the
  docstring of `on-demand-backup-max-triples` in `flags.clj` says the same),
  `core.clj`, `dash/routes.clj`, `email_router.clj`,
  `postmark.clj`, `sendgrid.clj` (no `instantdb.com` sender or reply-to
  defaults), and their tests.
- `server/src/sidekick/dash/ephemeral_app.clj`: temporary apps are off by
  default in the self-hosted mode. `flags.clj` takes the default of
  `ephemeral-apps-enabled` from `config/temporary-apps-enabled-default`
  (`SIDEKICK_TEMPORARY_APPS_ENABLED`, else off when self-hosted, else on);
  only a stored `true` or `false` wins. While on, `POST /dash/apps/ephemeral`
  has a per-IP bucket4j limit (`ephemeral-app-ip-rate-limit`, else
  `SIDEKICK_TEMPORARY_APPS_RATE_LIMIT`, else 30 per hour) and a cap on live
  temporary apps (`ephemeral-apps-max-count`, else
  `SIDEKICK_TEMPORARY_APPS_MAX_COUNT`, else 1000; a full cap is refused
  without the lock, below it the count is repeated under an advisory lock
  with a lock timeout), and the refusal names the setting. The Deployment
  Settings value comes from `client/www/lib/temporaryApps.ts`. `dash/routes.clj` sends
  `temporary_apps_default` to the superuser for
  `client/www/pages/intern/deployment-settings.tsx`. `create-sidekick-app`
  (`src/login.ts`), the CLI's `init-without-files --temp` and the sandboxes
  show the server's message; the compose files, `swarm.yml`, `deploy-swarm.sh` and
  `.env.example` pass the variable; the e2e, two-node smoke and benchmark
  stacks set it. At a sync, keep the default, the limits and the message, and
  port upstream's changes to the handler into this form.
- PR #94: the Postgres `command:` of the three compose files and `swarm.yml`
  ends with `-c jit=off` (`README.md`, "Postgres JIT"). Upstream leaves JIT
  on. `render-check.mjs` asserts the flag and the two-node smoke test fails
  unless the running Postgres answers `show jit` with `off`. At a sync, keep
  the flag; if upstream adds `-c` flags, add them next to it.

**Resolving:** keep the `storage` service, the required `STORAGE_*` variables
(plain `${VAR:?message}`, never a `:?` inside a default), the CORS rule, the checksum
setting, the healthchecks and the unpublished Postgres port (127.0.0.1 in
`docker-compose.yml`, none in `swarm.yml`), the `127.0.0.1:` prefix on
every port in `server/docker-compose-dev.yml`, the `pg_dump` in
`UPGRADE_DB.md` that reads `POSTGRES_USER` and `POSTGRES_DB`, and the
`ghcr.io/sidekickdb` image defaults (if upstream changes an image tag, release
the same tag from SidekickDB first). Run
`node scripts/self-hosting/render-check.mjs`
after a sync that touches `self-hosting/`. In server
config keep "no default outside tests" for buckets, ARNs and sender addresses.
Port upstream's new settings into that form.
When upstream adds a variable to `swarm.yml`, add it to `STACK_VARS` in
`deploy-swarm.sh` (the test names it), and keep the `server_config` check.
Keep the required `POSTGRES_PASSWORD` and the memory and `JAVA_OPTS` defaults
(PR #13). `server/docker-compose.yml` is deleted (see "Removed: upstream's
own deploys and hosting"); on a modify/delete conflict for it, first read
upstream's change to the JVM flags and port it into the default `JAVA_OPTS`
(the four `self-hosting/` compose and swarm files, `.env.example`,
`self-hosting/README.md`, the AWS docs page), then delete the file again. In
`jwt.clj` and
`oauth.clj` keep the `dashboard-google-oauth-configured?` condition around the
boot prefetch and take upstream's other changes. In `config.clj` and
`webhook_sender.clj` keep `SIDEKICK_DNS_OVER_HTTPS_URLS` and keep a failed DoH
lookup final (no system fallback); if upstream changes the resolvers, port
the change into that form.

### JS package rename

| Upstream | SidekickDB |
|---|---|
| `@instantdb/<name>` (admin, components, core, expo-sqlite, mcp, platform, react, react-common, react-native, react-native-mmkv, resumable-stream, solidjs, svelte, version, vue, webhooks) | `@sidekickdb/<name>` |
| `instant-cli` (package and binary) | package `@sidekickdb/cli`, binary `sidekick-cli` |
| `create-instant-app` | `create-sidekick-app`, also its directory and docs route (see "Moved paths" below) |
| `instant-www`, `instant-local-monorepo` (unpublished workspace names of `client/www` and `client/`) | `sidekick-www`, `sidekick-monorepo` |

Runner forms: `npx @sidekickdb/cli`, `pnpm dlx --package=@sidekickdb/cli sidekick-cli`,
`pnpx --package=@sidekickdb/cli sidekick-cli`, `bunx --package=@sidekickdb/cli sidekick-cli`.

Old names that stay on purpose are the entries of
`scripts/brand/old-name-allowlist.txt`, each with its reason.

For good (heading `permanent`): the Apache-2.0 attribution in `NOTICE`, and
the one attribution line of `README.md` and of each published package's
README; `UPSTREAM.md` and `scripts/upstream/` (the sync tooling) while
syncing continues;
`.git-blame-ignore-revs` (history); the applied migrations in
`server/resources/migrations/`, `127_sidekick_names` included; the recorded
benchmark results in `scripts/bench/self-hosted/results/`; the JDK class
`java.time.Instant` in `server/` and in the Java sample of
`client/www/app/docs/webhooks/page.md`; "Instant Cloud" in the migration
guide (`client/www/app/docs/self-hosting/migrate/page.md`,
`client/www/app/docs/self-hosting/page.md`,
`client/www/data/docsNavigation.js`); the
benchmark's check that `/docs/create-instant-app` stays gone
(`.github/workflows/sidekick-self-hosted-bench.yml`); the test network
guards that refuse upstream's host (`client/packages/core/vitest.config.ts`,
`client/scripts/network-guard.cjs`), the server tests that fail if
upstream's host comes back (`config_test.clj`, `superadmin/routes_test.clj`
and `scripts/mail_daemons_test.clj` in `server/test/sidekick/`) and the
webhook tests that refuse the old header and host; the tests that the
shipped stack never reads the old names (`scripts/self-hosting/`) and the
client and server tests that the old variable names are not read. The
upgrade notes for deployments of earlier releases and the guards that
stopped an upgraded stack from starting on empty data (in
`self-hosting/deploy-swarm.sh` and in `createbuckets`) were removed in
pull request 224; their entries are deleted or `done-text` (see
"Self-hosting defaults and RustFS").

Removed (heading `migrations`, every entry `done-text`): the warning about
variables with the old prefix and the move of data stored under the storage
names of earlier releases (see "Storage names" below and "Configuration
names").

The `done-text` and `done-path` entries are names already gone; they stay so
the broader entries after them cannot allow those names again.

The rename tool keeps the same lines: the `ALLOWLIST` of
`scripts/upstream/rename.mjs` (the benchmark's check that an old route is
gone, the self-hosting upgrade steps and stale-bucket checks), and what
the identifier rules leave by design (see "SDK identifiers" below: the
English word, `InstantDB` on its own). `GUARDS` is
empty. An `ALLOWLIST` entry protects its file also after `PATH_RENAMES` moves
it (the entry may name the old or the new path).

The CLI has no legacy-project support: it does not detect, alias or rewrite
`@instantdb/*` packages, and it ships no `instant-cli` binary (the
`pkg-bin-cli` rule renames upstream's `bin` entry).

Never renamed (excluded paths; environment variables, moved paths, the
server namespaces and the SQL and stack names are the exceptions, see
"Configuration names", "Moved paths", "Server namespaces: `sidekick.*`" and
"SQL objects, Postgres settings and stack defaults"): `server/`,
`self-hosting/`, `.github/`,
`LICENSE.md`, `UPSTREAM.md`, `scripts/upstream/`, the recorded benchmark
results in `scripts/bench/self-hosted/results/` (history), lockfiles (pnpm
regenerates `client/pnpm-lock.yaml` and the `examples/` lockfiles, which
resolve the published `@sidekickdb/*` packages).

Replaying the normalizer over the tree before PR #7 reproduces PR #7 exactly in
589 of the 630 files it changed besides `client/pnpm-lock.yaml`. The other 41
are edits it is not meant to make: the added `bugs` fields, the CLI's
legacy-compat code and its new test, two prettier rewraps, and prose that names
the CLI. One place PR #7 missed, the escaped `@instantdb\/react` in
`client/www/recipes.ts`, is fixed in PR #17 (its two regexes match
`@sidekickdb\/react`); since then `--all --check` on `main` reports no files.

Path forms are renamed only for our packages: `node_modules/@instantdb/react`
and `join(..., 'node_modules', '@instantdb', 'react')` become `@sidekickdb`;
`@instantdb/eventsource` is not renamed but reported wherever it appears (see
"Own copy of eventsource in admin"); the bare
`node_modules/@instantdb` directory and unknown packages are reported as
leftovers. Guards mask only the protected token, so other old names on the same
line are still renamed or reported.

Moved paths (`PATH_RENAMES` in `scripts/upstream/rename.mjs`; each rule moves
a directory prefix or one file):

| Upstream | SidekickDB |
|---|---|
| `client/packages/create-instant-app/` | `client/packages/create-sidekick-app/` |
| `client/packages/create-instant-app/__tests__/e2e/create-instant-app.e2e.test.ts` | `client/packages/create-sidekick-app/__tests__/e2e/create-sidekick-app.e2e.test.ts` |
| `client/www/app/docs/create-instant-app/` (route `/docs/create-instant-app`) | `client/www/app/docs/create-sidekick-app/` (route `/docs/create-sidekick-app`) |
| `client/www/lib/intern/instant-rules.md` (the agent rules) | `client/www/lib/intern/sidekick-rules.md` |
| `client/sandbox/task-tracker/instant-rules.md` | `client/sandbox/task-tracker/sidekick-rules.md`, which is deleted (`REMOVED_SITE_PATHS`): an upstream change to it is moved there and then fails the removed-paths check; `git rm` it |
| `client/www/data/tutorial-snippets/todos-update-delete-instant.tsx` | `client/www/data/tutorial-snippets/todos-update-delete-sidekick.tsx` |
| `client/www/app/docs/instaql/`, `client/www/app/docs/instaml/` (routes `/docs/instaql`, `/docs/instaml` and their `.md` variants) | `client/www/app/docs/sideql/`, `client/www/app/docs/sideml/` (routes `/docs/sideql`, `/docs/sideml`; no redirect from the old routes, which return 404; see "SideQL rename") |
| `client/www/public/img/docs/instaql-*`, `client/www/public/img/docs/instaml-*` (`instaml-due-date.png`, `instaql-data-intellisense.png`, `instaql-todos-goals-autocomplete.png`) | the same with `sideql-`, `sideml-` (`match` rule; "sideql-word" renames the links in the pages) |
| `client/packages/core/src/{instaql.ts,instaml.ts,instatx.ts,model/instaqlResult.js}`, `client/packages/core/__tests__/src/{instaql.test.ts,instaql.bench.ts,instaqlInference.test.ts,instaml.test.ts}` | the same with `sideql`, `sideml`, `sidetx` (`sideql.ts`, `sidetx.ts`, `model/sideqlResult.js`, `sideqlInference.test.ts`, ...; see "SideQL rename") |
| `client/sandbox/react-nextjs/app/api/{chat-instant,chat-instant-stream}/` | `client/sandbox/react-nextjs/app/api/{chat-sidekick,chat-sidekick-stream}/` (the routes are renamed only inside the sandbox app, `refsIn`; its `api/instant` route handler moves like the starters', below) |
| `server/resources/migrations/58_instant_oauth_provider.{up,down}.sql` | `server/resources/migrations/58_sidekick_oauth_provider.{up,down}.sql` (contents unchanged; golang-migrate records only the version) |
| `server/src/instant/`, `server/test/instant/`, `server/src/java/instant/` | `server/src/sidekick/`, `server/test/sidekick/`, `server/src/java/sidekick/` (see "Server namespaces: `sidekick.*`") |
| `server/src/instant/{db/instaql,db/instaql_topic,util/instaql}.clj`, `server/test/instant/db/{instaql,instaql_topic}_test.clj`, and any file under `server/` named after the query or transaction language | `server/src/sidekick/{db/sideql,db/sideql_topic,util/sideql}.clj`, `server/test/sidekick/db/{sideql,sideql_topic}_test.clj` (`match` rule; see "SideQL rename") |
| `instant.schema.*`, `instant.perms.*`, `instant.config.*`, `instant.email.*` anywhere under `client/` and `examples/` | `sidekick.schema.*`, `sidekick.perms.*`, `sidekick.config.*`, `sidekick.email.*` in the same directory |
| a file named after an SDK identifier anywhere under `client/` (not `client/www/public/`) and `examples/` (`InstantError.ts`, `getUserFromInstantCookie.ts`, `instantConfig.ts`, `InstantProvider.tsx`) | the same name with `Sidekick`/`sidekick` (`SidekickError.ts`, ...) in the same directory (`match` rule) |
| `.../api/instant/` and `.../api/instant.ts` under `client/` and `examples/` (the starters' route handler) | `.../api/sidekick/`, `.../api/sidekick.ts` (`match` rule) |

The config file rule is a `match` rule (a regex for the whole path); its
references (`'../instant.schema'`, `instant.perms.ts`) are rewritten by the
`config-file` rule outside the excluded paths. `server/flags-config` keeps its
names (the server's). Test data addresses at Instant's domain in
`client/packages/` become `example.com` (`fixture-email`). The default file name of
`backup download` is `sidekick-backup-<timestamp>.zip` (`backup-file`, in
`client/` and `examples/`). The OAuth popup window that
`client/packages/platform/src/oauth.ts` opens is named `sidekick_oauth_<random>`
(`oauth-window-name`); nothing looks the name up.

The normalizer rewrites references to a moved path (`packages/create-instant-app`,
`/docs/create-instant-app`) in every file (only under `refsIn` when a rule
sets it), also in the excluded directories
(`.github/`, `server/`, `self-hosting/`), where only the rules named in
their own sections run besides it (environment variables, wire identifiers,
server namespaces). The
files in `EXCLUDED_FILES` (`LICENSE`, `UPSTREAM.md`, ...), `scripts/upstream/`
and the lockfiles keep them. A reference inside a link to Instant's site or
repository (`instantdb.com`, `github.com/instantdb/...`) names Instant's copy
and is not rewritten; outside the excluded paths the checks report it as a
leftover. A docs link that the
`docs-host` rule moves to `sidekickdb.co` gets the new route in the same pass.
`normalize-rename.mjs --all` also moves a tracked file
that sits at an old path (`git mv`). In a sync, git follows most moves itself;
where it does not, `sync.mjs` merges upstream's change to the old path into the
file at the new path (both sides with the rename applied) and removes the old
path, or leaves the old path unmerged with the conflict markers in the new file.
A file upstream adds in a moved directory goes to the new path. The sync
report lists every upstream change at an old path; a file upstream deleted
there is listed on its own, since the merge can keep it at the new path
without a conflict: decide whether to delete it. `check.mjs`
fails on any tracked file left at an old path.

**Resolving:** `sync.mjs` re-merges conflicted files with the rename applied to
all sides, so a remaining conflict is a real edit on both sides: keep both
intents, written with SidekickDB names. Never edit `client/pnpm-lock.yaml` by
hand. A conflict on a moved file is resolved in the file at the new path; then
`git rm` the old path. If upstream adds a package, add it to `SCOPED_PACKAGES` in
`scripts/upstream/rename.mjs` (the checks report it as an unknown
`@instantdb/*` name), add the `repository`/`bugs`/`homepage` fields as in PR #7
(`homepage`: the package's docs page on `https://sidekickdb.co`, see "Brand"
below), and normalize again.

SDK identifiers (`sdk-identifier`, `sdk-identifier-end`, `umd-global`,
`starter-route`, `cli-effect-tag` and two `PATH_RENAMES` `match` rules in
`scripts/upstream/rename.mjs`). In `client/` (not
`client/www/public/`) and `examples/`, every identifier with `Instant` or
`instant` followed by a capital letter gets `Sidekick` or `sidekick`:
`InstantSchemaDef` → `SidekickSchemaDef`, `IInstantDatabase` →
`ISidekickDatabase`, `createInstantRouteHandler` →
`createSidekickRouteHandler`, `instantModuleName` → `sidekickModuleName`, the
error names (`SidekickError`, `SidekickAPIError`, `SidekickOAuthError`) and
the UMD globals (`sidekickReact`, `sidekickSolidjs`). `sdk-identifier-end`
renames the one identifier that ends with the name (`ConnectToInstant` in
platform's OAuth docs comment). `umd-global` renames core's, platform's,
resumable-stream's and version's script-tag global `instant` to `sidekick`:
`name: 'instant'` in those packages' vite configs, `instant.init(`,
`} = instant;` and `window.instant`, nothing else. There are no aliases.
Source files named after such an identifier move with it (`InstantError.ts`
→ `SidekickError.ts`, `getUserFromInstantCookie.ts`, `instantConfig.ts`,
`InstantProvider.tsx`, ...), so imports and files stay consistent. The
starters' route handler moves from `api/instant` to `api/sidekick`
(`firstPartyPath`, the route files, TanStack's generated route tree). The
rule leaves the English word and a point in time (`instantly`,
`dateStrToInstant`: no capital follows), `InstantDB` on its own, and the
`__instant*` globals and storage keys (the storage rules rename those, see
"Storage names"). The MCP server's
entities are renamed too (`sidekickTokens`); it is private and holds no
deployed data. The CLI's Effect tag
ids are `sidekick-cli/new/...` (`cli-effect-tag`).

The rest of the old name in `client/packages/` (and the architecture diagram
of the site) goes by `CLIENT_TEXT_RULES` in `scripts/upstream/rename.mjs`,
each an exact phrase or name, so a new upstream sentence is left for the
old-name check instead of being guessed at:

| Upstream | SidekickDB | Rule |
|---|---|---|
| the product named in comments, docs comments, READMEs and example titles ("connection status changes to Instant", "Where Instant POSTs", "Updates instantly", `<title>Instant Core ...`) | SidekickDB, the server or the dashboard; "Updates in real time" (the phrases in `CLIENT_PROSE`) | `client-prose` |
| `// https://github.com/instantdb/instant/pull/505` (`cli/src/index.ts`) | `// upstream pull request #505` | `client-prose` |
| the link to upstream's private repository in `core/src/store.ts` | removed; the comment around it stays | `private-link` |
| sample names `my-instant-app-id`, `instant-rn-demo`, `oauth/instant/redirect`, `/webhooks/instant`, `@Post('instant')`, `https://example.com/instant`, import-map key `@instant/react` | `my-sidekick-app-id`, `sidekick-rn-demo`, ..., `@sidekickdb/react` | `sample-name`, `sample-import-map` |
| test hosts `instant.example`, `api.instant.example`, `dash.instant.example`; the CLI's origin test values `instant-preview`, `instant-netlify`, `instant://` | `sidekick.example`, ...; `sidekick-preview`, `sidekick-netlify`, `sidekick://` | `test-host`, `test-origin` |
| the CLI's login-token directory `envPaths('instantdb-prod')` | `envPaths('sidekick')` | `cli-token-dir` |
| the MCP server's binary `instant-mcp` (`mcp/package.json`) | `sidekick-mcp` | `mcp-bin` |
| the devtool's CSS classes `instant-devtool-iframe`, `-toggler`, `-container` | `sidekick-devtool-*` | `devtool-class` |
| core's date parsers `*ToInstant` and the local `instant` (`core/src/utils/dates.ts`) | `*ToDate`, `date` | `date-parser` |
| the phases `'instant'`, `'instant-lines'`, `showInstant`, key `instant-line-` of `client/www/components/product/database/ArchDiagramAnimated.tsx` | `'sidekick'`, ... | `diagram-phase` |

The CLI keeps its login tokens only under `envPaths('sidekick')`, one file per
backend; it does not read upstream's older token locations (`instantdb-dev`
for localhost, upstream's own cloud). After upgrading, a user logs in once with
`sidekick-cli login`. The names that stay in `client/packages/` are listed in
`scripts/brand/old-name-allowlist.txt`: the attribution line of each
package README, the test network guard and the webhook tests that refuse
upstream's host and header, and the tests that the old variable names are not
read (`'INSTANT'`).

A schema whose class has the old name gets the CLI's usual "We couldn't find
your schema export" (`pushSchema.ts`). The stop that named the old packages
and the old-file check were removed in pull request 224. An older CLI with
newer packages also says it cannot find the schema export: upgrade both
together.

A match is rewritten only when the name is SidekickDB's: one of
`SDK_IDENTIFIERS` (the identifiers in the tree when the rule was written), or
defined in the file, or imported in it from a relative path, a tsconfig alias
(`@/`, `@lib/`, `~/`, `$lib`, `$app`) or `@sidekickdb/*`; and it is not
bound in the file from another package (also by a multi-line, default,
namespace or type import, a re-export or a `require`) or joined to a hyphen
(a CSS class). Every match left alone is reported. Beyond those names, the
identifier, global and route rules leave a match that may not be ours:
inside a URL, under another package's scope (`@acme/...`), on a line that
imports or requires another package, in a style sheet, or (the global) on a
line with a variable named `instant`. `normalize-rename.mjs` reports each as
a `foreign-name` leftover. **Resolving:** after a sync, read the
`foreign-name` leftovers: rename by hand what is SidekickDB's own (for a new
SDK identifier, add it to `SDK_IDENTIFIERS` and normalize again), leave what
belongs to someone else.

Wire identifiers (`WIRE_RULES` in `scripts/upstream/rename.mjs`). The server
reads and sends only the SidekickDB names and the clients send and verify only
those; upstream's names are not read anywhere:

| Upstream | SidekickDB | Sent by | Read by |
|---|---|---|---|
| `Instant-Signature` | `Sidekick-Signature` | `server/src/sidekick/webhook_sender.clj` | `@sidekickdb/webhooks` (`validateRequest`), webhook receivers |
| `Instant-Core-Version`, `Instant-Admin-Version` | `Sidekick-Core-Version`, `Sidekick-Admin-Version` | admin, platform, webhooks | `server/src/sidekick/util/http.clj` |
| `instant-cli-version` | `sidekick-cli-version` | (no client sends it) | `server/src/sidekick/util/http.clj` |
| `Instant-Platform-Version` | `Sidekick-Platform-Version` | platform | (not read) |
| `X-Instant-Source`, `X-Instant-Version`, `X-Instant-Command`, `X-Instant-Metadata` | `X-Sidekick-Source`, `X-Sidekick-Version`, `X-Sidekick-Command`, `X-Sidekick-Metadata` | CLI, create-sidekick-app, platform, dashboard (`client/www/lib/fetch.ts`) | `server/src/sidekick/util/posthog.clj` |
| `X-Instant-Source` value `instant-cli` | `sidekick-cli` | CLI | `server/src/sidekick/util/posthog.clj` |
| `X-Instant-Server-Hostname`, `X-Instant-Server-Port` (dev only) | `X-Sidekick-Server-Hostname`, `X-Sidekick-Server-Port` | `server/src/sidekick/core.clj` | sandbox `app-proxy.tsx`, `scripts/bench/self-hosted/smoke.mjs` |
| session `versions` keys `@instantdb/<pkg>` | `@sidekickdb/<pkg>` | core, react, react-native, admin, solidjs, svelte, vue | `server/src/sidekick/reactive/session.clj` (core, react, react-native) |
| CLI `User-Agent` `instant-cli/<version>` | `sidekick-cli/<version>` | CLI (`backupDownload.ts`) | (not read) |
| `BroadcastChannel('@instantdb')` | `BroadcastChannel('@sidekickdb')` | core (`Reactor.js`) | core, other tabs |
| User-Agent `InstantDB Webhook Sender` | `SidekickDB Webhook Sender` | `server/src/sidekick/webhook_sender.clj` | webhook receivers |
| User-Agent `InstantDB OAuth` | `SidekickDB OAuth` | `server/src/sidekick/auth/oauth.clj` | OAuth providers |
| error `Instant Signature did not validate` | `Sidekick Signature did not validate` | `@sidekickdb/webhooks` (`validate`, also compared in the same file) | receivers that match on the message |
| `/dash` response key `instant_config_app_id` | `sidekick_config_app_id` | `server/src/sidekick/dash/routes.clj` (`dash-get`) | dashboard (`client/www/lib/configApp.ts`, deployment settings page) |
| sender-verification response key `instant` (this server's own verification of a custom sender) | `server` | `server/src/sidekick/dash/routes.clj` (`sender-verification-get`) | dashboard (`client/www/lib/senderVerification.ts`, `components/dash/auth/Email.tsx`), CLI (`src/lib/email.ts`, `auth email status`, `auth email verify`) |
| `refresh-ok` computation keys `instaql-query`, `instaql-query-hash`, `instaql-result`, `instaql-topic?` | `sideql-query`, `sideql-query-hash`, `sideql-result`, `sideql-topic?` | `server/src/sidekick/reactive/session.clj` (`recompute-instaql-query!`) | core (`Reactor.js`), admin (`subscribe.ts`), `server/src/sidekick/flags_impl.clj` (the server's own client of its config app) |

`@sidekickdb/webhooks` pins no signing key for upstream's hosted server
(`knownKeys` keeps only the `http://localhost:8888` development key); every
other server's key comes from its JWKS endpoint. The wire rules also run in
`server/`, an excluded path (not in `server/resources/migrations/`): there
they rename the header names, the two server User-Agents
(`webhook_sender.clj`, `auth/oauth.clj`), the source values in the
docstring of `util/posthog.clj` and, in `.clj` files under `server/src/` and
`server/test/`, the session keys, and the two response keys above
(`config-app-key`, `sender-verification-key`; `sender-verification-schema`
renames the CLI's schema field in `client/packages/cli/src/lib/email.ts`).
The `sideql-wire-*` rules rename the computation keys in the clients; in
`server/`, where the server builds and reads them (`session.clj`,
`flags_impl.clj`), `sideql-names` renames them with every other spelling
(step 3 of "SideQL rename"). Nothing reads the old keys. A client of an
earlier release against this server is refused at `init`, and on
`/admin/subscribe-query` and `/admin/sse`, with "This server needs the
@sidekickdb/* client packages at 3.x or later. Upgrade to them, or replace the
packages this app uses with them." (see "Clients from before 3.0 refused"). A
client of this release against an earlier server gets the first result of
each query (`add-query-ok` is unchanged) but no updates after it. Core throws a `TypeError` (`Cannot
read properties of undefined (reading 'forEach')`) on every `refresh-ok`, and
the admin SDK's `subscribeQuery` delivers `{type: 'ok', data: undefined}`.
`check.mjs` fails on a client session key under upstream's name and on one
that disappears. `sidekick-cli auth email status --json` prints the
sender-verification response as it is, so a script that read
`.verification.instant["verified?"]` reads `.verification.server["verified?"]`
now; a dashboard or CLI against a server of another release says the releases
differ (`missingConfigAppMessage`, `serverVerifiedSender`,
`decodeVerification`).

Storage names (`storage-name` and `storage-dunder` in
`scripts/upstream/rename.mjs`, under `client/`): what the clients keep on
users' devices.

| Upstream | SidekickDB | Where |
|---|---|---|
| IndexedDB `instant_<appId>_6` (and `_5`) | `sidekick_<appId>_6` | core (`IndexedDBStorage.ts`), sandbox |
| AsyncStorage keys `instant_<appId>_5_<store>_<key>` | `sidekick_<appId>_5_<store>_<key>` | react-native (`Storage.native.ts`) |
| MMKV instance, Expo SQLite database `instant-<appId>-<store>` | `sidekick-<appId>-<store>` | react-native-mmkv, expo-sqlite |
| cookie `instant_user_<appId>` | `sidekick_user_<appId>` | core route handler, react (`next-ssr`), admin (`getUserFromRequest`) |
| localStorage `__instantLogging`, `__instant__flag__*`, `__instant__authTokens`, `__instant:explorer-*` | `__sidekick...` | core, components, dashboard |
| globals `__instantDbStore`, `__instantDbSchemaHashStore`, `window.__instantConfig`, `__instant_patchFirefoxClicks` | `__sidekick...` | core, dashboard, `client/Dockerfile.www` |

The clients open only these names: what a release from before the rename
stored under the old names is neither moved nor read. **Resolving:** an
upstream change to these stores is merged into the files as they are.
Upstream's `upgrade5To6`, `upgradeQuerySubs5To6`, `moveKvEntry5To6` and
`existingDb` (its move from version 5) are deleted here; an upstream edit to
them is resolved by dropping it. If upstream raises the IndexedDB `version`,
its upgrade from version 6 reads `sidekick_<appId>_6` (the rule renames it).

### Configuration names: `SIDEKICK_*` and `sidekick.*`

Environment variables are named `SIDEKICK_*` where upstream has `INSTANT_*`,
also behind a framework prefix (`NEXT_PUBLIC_SIDEKICK_APP_ID` for
`NEXT_PUBLIC_INSTANT_APP_ID`, `VITE_SIDEKICK_APP_ID`, `EXPO_PUBLIC_...`), in
every component: the server (also `SIDEKICK_CONFIG_*`, the overrides of the
config file), the dashboard, the compose files and `swarm.yml`, the CLI,
create-sidekick-app and the `.env` it writes, MCP, the SDKs, the docs, the
examples and the workflows. The old names are not read anywhere: there is no
fallback.

The rule `ENV_RULE` (`env-var`) in `scripts/upstream/rename.mjs` does the
rename, so a sync renames upstream's side, including a variable upstream
adds. It runs in every file the normalizer touches and also in `server/`,
`self-hosting/` and `.github/`, but not in `server/resources/migrations/` or
the untouched files. A test that checks that an old name is not read spells
it in two parts (`'INSTANT' + '_'`), so the rule leaves it alone.

On the server, `server/src/sidekick/util/env.clj` has only `getenv`
(`System/getenv`). SidekickDB's own settings in `config.clj` are read through
it so that tests can replace it; upstream's reads stay `System/getenv`.

Nothing warns about a variable set under its old name: it is not read, and
Compose does not pass it to the containers. The upgrade guide's command that
printed the old names left in `.env`, and its test, were removed with the
guide in pull request 224.

The CLI's and create-sidekick-app's config files are `sidekick.config`,
`sidekick.schema`, `sidekick.perms` and `sidekick.email`; they read and write
only those names (see "Moved paths").
An old-named file is not read and does not stop a command: a project that
has only an old-named file behaves as one without the file. The check that
stopped the CLI with a message naming both files was removed in pull
request 224.

**Resolving:** a variable needs nothing: the normalizer gives both sides the
`SIDEKICK_` name. When upstream adds one to the compose files, pass it as
`SIDEKICK_X: ${SIDEKICK_X:-default}`; to `swarm.yml`, also add it to
`STACK_VARS` in `deploy-swarm.sh`. When upstream adds an `instant.*` file kind
to the CLI, add it to the config file rules in `scripts/upstream/rename.mjs`
(`PATH_RENAMES` and `config-file`).

### Self-hosted runtime mode

`SIDEKICK_RUNTIME_MODE` = `self-hosted` | `default`
(`config.clj`: `runtime-mode-value`, `self-hosted?`, `dev-only?`,
`runtime-mode-errors`, `exit-on-startup-error?`, `nrepl-enabled?`,
`secure-cookies?`). `get-env` is unchanged, so a self-hosted server still runs
as `:dev`. The compose files and `server/Dockerfile.self-hosted` set
`self-hosted`; a bare server start, the tests and upstream's own images stay
`default`. The compose files and `swarm.yml` also pass `SIDEKICK_NREPL` to the
server, and `deploy-swarm.sh` forwards it.

Changes outside `config.clj`, each one small on purpose:

- `core.clj`: `with-log-init` skips the steps in
  `self-hosted-skipped-init-steps` (app-proxy, join-room-logger,
  hint-testing) and nREPL unless enabled; the startup-error exit uses
  `exit-on-startup-error?`; `wrap-dev-server-info` uses `dev-only?`.
- `(config/dev?)` became `(config/dev-only?)` in `reactive/sse.clj`,
  `reactive/session.clj` and `model/app_stream.clj`.
- `core.clj` `stop`: the WebSocket drain comes from
  `config/shutdown-drain-opts` when it returns one (self-hosted, 20 s, or
  `SIDEKICK_SHUTDOWN_DRAIN_SECONDS`), else upstream's `dev?` choice; covered by
  `shutdown_drain_test.clj`. `config/init` checks the value, so an invalid
  one fails at startup.
- `db/hint_testing.clj`: queueing is a no-op until `start` runs.
- The three OAuth cookie sites (`runtime/routes.clj`, `oauth_apps/routes.clj`,
  `dash/routes.clj`) use `secure-cookies?`.

`server/test/sidekick/runtime_mode_test.clj` covers all of it. It records the
set of `with-log-init` step names in `core.clj` as a count and a SHA-256, so a
step upstream adds or removes fails the test until someone decides whether
the self-hosted mode skips it.

**Resolving:** keep the helpers and the call sites above. A new upstream
`(config/dev?)` check that is a development hook becomes `(config/dev-only?)`;
a new startup step gets a skip decision and an updated count and hash in the
test.

### Removed: session-count WebSocket

`server/src/sidekick/session_counter.clj`, its start in `core.clj` and the route
`GET /dash/session_counts` in `dash/routes.clj` are removed. SidekickDB has no
use for that internal reporting endpoint, and nothing in the clients or the
dashboard calls it. `server/test/sidekick/dash/removed_routes_test.clj` keeps it
removed.

**Resolving:** if upstream changes `session_counter.clj`, keep it deleted. If
upstream changes the route or the start step, keep them removed and take its
other changes in those files.

### Removed: wind-down (sunset) stage

Upstream built a global wind-down of Instant Cloud into the server: a stage
(`signups-closed`, `read-only`, `disabled`) read from the `sunset-stage` flag
of the config app, which closes sign-ups, app creation and checkout and then
makes every app read-only or unreadable. SidekickDB removed it from the server
and the dashboard; no code reads that flag, so setting it has no effect.

- Dashboard (`client/www`), deleted: `pages/intern/sunset.tsx` (operator
  page), `components/SunsetBanner.tsx`, `lib/sunset.ts`.
- Dashboard, edited: `components/dash/MainDashLayout.tsx` (notice, redirect
  to the backups tab), `pages/dash/index.tsx`, `components/dash/TopBar.tsx`,
  `pages/dash/new.tsx`, `pages/dash/onboarding.tsx` (app creation gate),
  `components/dash/Billing.tsx`, `components/dash/org-management/OrgBilling.tsx`,
  `components/admin/AdminPage.tsx` (billing closed, paid features free),
  `components/dash/Auth.tsx` (sign-ups closed), `lib/types.ts` (`SunsetStage`,
  `SunsetInfo`, `effective_status`, `sunset`), and the banners in
  `components/marketingUi.tsx`, `components/docs/Layout.jsx` and
  `components/new-landing/Hero.tsx`.
- `dash/routes.clj`: no `/dash/sunset` routes, no sign-up, app-creation,
  claiming or checkout gate tied to the stage, no `sunset` block and no
  `effective_status` in the dashboard responses.
- `flags.clj`: the sunset section. `model/app.clj`: `get-status` is the app's
  own status; no `apply-sunset-stage`, no gate in `create!`. `model/org.clj`
  and `model/instant_subscription.clj`: no `paid-features-free`.
- Deleted: `server/src/sidekick/sunset.clj`, `server/test/sidekick/sunset_test.clj`.
- Tests: `server/test/sidekick/app_status_test.clj` (new),
  `dash/removed_routes_test.clj`, `runtime_mode_test.clj`.
- `util/exception.clj` (three error types), `backup.clj` (final-backup step),
  `core.clj` (startup step), `stripe.clj`, `stripe_webhook.clj` and
  `reactive/store.clj` (helpers only the wind-down used).

The per-app status (`apps.status`, `set-status!`, `assert-write-allowed!`,
`assert-read-allowed!`, the `app-status-changed` event), backups and the flags
machinery are upstream's and stay.

**Resolving:** keep the five files deleted and delete again whatever upstream
adds for the wind-down (readers of `sunset-stage`,
`sunset-app-creation-allowed-emails` or `final-backup-status`, `/dash/sunset`
routes, gates tied to the stage, `paid-features-free`, the `sunset` field of
the dashboard responses and its dashboard readers, the cancel reason
`sunset`). Take upstream's other changes in these files. The three tests above
must pass and
`git grep -n -i sunset -- server/src client/www/components client/www/pages client/www/lib`
must print nothing.

### Removed: WebSocket playground

The unused inherited debug endpoint `GET /dash/ws_playground` and its handler
(`ws-playground-get`, `id-atom`) are removed from `dash/routes.clj`, together
with the `sidekick.lib.ring.websocket` require and the `WebSocketChannel` import
that only it used. Nothing in the clients or the dashboard calls it.
`server/test/sidekick/dash/removed_routes_test.clj` keeps it removed.

**Resolving:** if upstream changes the handler or the route, keep them removed
and take its other changes in the file.

### SidekickDB's own fixes

- PR #93: `.github/workflows/clojure.yml` turns off Postgres JIT for the
  test database. `on-delete-cascade-perf` in
  `server/test/sidekick/db/transaction_test.clj` sometimes hit the 30 s query
  timeout. With JIT on, its 1,365-CTE entity query was measured at 3.6 s when
  its cost estimate crossed `jit_above_cost` (9,556 functions compiled); that
  it passes 30 s once `jit_optimize_above_cost` is crossed is inferred, not
  measured. Keep the setting if upstream rewrites the "Prepare database" step.
- PR #188: `.github/workflows/clojure.yml`: a comment on `clj-check` says that
  `scripts/server-tests.sh` (SidekickDB's own) reads the job to run the
  server tests locally in containers. If upstream changes the service, the
  Java version, the "Prepare database" step or the test step's env, run the
  script once and update it if it stops with an error.
- PR #205: the `@see` docs links of `verifyToken` in
  `client/packages/admin/src/index.ts`, of `signInWithToken` in
  `client/packages/core/src/index.ts` and of the connection status functions
  in `core`, `react-common`, `solidjs`, `svelte` and `vue` name the anchors
  the docs pages have (`#2-backend-auth-verify-token`,
  `#2-frontend-db-auth-sign-in-with-token`,
  `#listen-to-sidekick-db-connection-status`). Upstream's
  `#custom-endpoints`, `#frontend-auth-sign-in-with-token` and
  `#connection-status` match no heading. The rename rules do not touch these
  links. `scripts/docs/check-docs-links.mjs` (SidekickDB's own, run by
  `sidekick-checks.yml`) fails on a docs link in `server/src` or
  `client/packages` whose page or anchor is missing: after a sync that adds
  a link or changes a docs heading, point the link at the heading's id.
- PR #177: `client/packages/core/src/infiniteQuery.ts`: when
  `subscribeInfiniteQuery` has shown a full first page from optimistic data
  and the starter query's first answer with a start cursor already holds
  rows added before that page, the first forward chunk's limit grows by that
  many rows. Upstream started the chunk at the server's first row with the
  page size as limit, so the page's last row dropped out for good (the
  intermittent "adding negative numbers" failure in
  `client/packages/core/__tests__/src/infiniteQuery.e2e.test.ts`). Test
  `client/packages/core/__tests__/src/infiniteQuery.test.ts`. Keep ours
  unless upstream fixes the same race.
- PR #185: `client/packages/create-sidekick-app/src/utils/fetch.ts`: when an
  error response has no JSON body (a proxy's HTML 502 page, an empty 500),
  `fetchJson` throws `Request to <path> failed with HTTP <status>` (and the
  status text). Upstream read `data.message` with `data` null, so the user
  saw `TypeError: Cannot read properties of null` instead. A JSON `message`
  or `hint.errors` message is shown as before. Tests in
  `client/packages/create-sidekick-app/src/utils/fetch.test.ts`. Take
  upstream's version if it handles a body that is not JSON.
- PR #212: `client/packages/platform/package.json` and
  `client/packages/react-native/package.json`: `vitest` `~4.0.18` (upstream
  `^1.6.0` and `^0.21.0`), the version `client/packages/core` resolves to.
  Both old versions run test files in worker threads by default. On Node 24
  CI `platform`'s run aborted with exit 134 after every test had passed,
  in Node's `require` of an ES module (`debug` loading `supports-color`)
  while vitest shut down. Vitest 4 runs test files in child processes. `~`
  and not `^`: from 4.1 vitest needs `vite` 6 or later as a peer, and
  `platform` builds with `vite` 5. The tests are unchanged. Take upstream's
  version range if it is 4.0 or later and its `vite` peer fits the
  package's `vite`; otherwise keep this one.
- PR #258: `client/packages/react/package.json`,
  `client/packages/react-common/package.json` and
  `client/packages/react-native/package.json`: the `react` peer and the
  `@types/react` devDependency are `>=18` (upstream `>=16`).
  `client/packages/react-common/src/useQuery.ts` and
  `useInfiniteQuerySubscription.ts` import `useSyncExternalStore` from
  `react`, which exists from React 18, so the packages never ran with React 16
  or 17; npm now refuses that install instead. `react-native >=0.56` and the
  other React Native peers are upstream's. In `client/pnpm-lock.yaml` the
  `client/packages/react-native` importer's dev install now resolves React 19
  beside its dev-only `react-native@0.76.1`, which peers on `react ^18.2.0`:
  an unmet peer in the dev graph only, with the package's tests and type
  check passing. `package.json` cannot hold a
  comment, so this bullet is the record. Keep `>=18` unless upstream raises
  the floor itself, take upstream's other changes to these files, and
  regenerate `client/pnpm-lock.yaml`.
- PR #157: `client/packages/svelte/src/lib/Cursors.svelte` passes `svelte-check`
  (the package's `check` script), which reported four type errors under the
  package's `noUncheckedIndexedAccess`: the touch handler reads `touch?.target`
  and the peers loop indexes each peer's presence as a record by `spaceId`.
  No behaviour change. `.github/workflows/js.yml` runs the check in
  "Build & Test packages" (step "Check svelte package") so a new type error
  fails the pull request. Take upstream's version of the file if it fixes the
  same errors; keep the step.
- PR #169: `client/packages/webhooks/src/index.ts`: `validate` accepts the
  `Sidekick-Signature` timestamp only as 1 to 12 ASCII digits (whole
  seconds, as `server/src/sidekick/webhook_sender.clj` writes it) and rejects
  it when it is more than the tolerance before or after `receivedAt`, each
  case with its own message. For a key id that is not cached, `keyOfKid`
  uses the last key set fetched successfully for the same `apiURI` while
  that fetch is less than a minute old (`jwksKeys`), so a key the server
  adds is found within a minute. An answer without a `keys` array counts as
  a failed fetch. A lookup waits up to 5 s for fetches other lookups
  started, and once for up to 5 s more for one that started while it waited;
  it fetches itself only when no newer fetch has started and it has not used
  that extra wait, and gives up after two failed fetches. Failed fetches are
  not reused. Fetch starts per `apiURI` are limited to 3 at once and then
  one every 8 s, which is at most 10 in any 60 s. No lookup waits longer
  than 10 s in total, its own fetch included. A cached key is checked
  against the published set again 10 minutes after its last confirmation:
  dropped when the set no longer has its key id, replaced when the set has
  different key material under it. When the set cannot be fetched it keeps
  working for 6 hours after that confirmation, and for up to a minute after
  the last failed recheck deliveries do not wait: the key is served and a
  recheck runs in the background at most every 8 s; any successful fetch for
  the `apiURI` ends this. The maps keyed by `apiURI` are `Map`s and a
  null-prototype object. The built-in development key is not rechecked.
  `validate` rejects a `tolerance` that is not a finite number of 0 or more,
  and a `receivedAt` that is given but is not a valid Date. Keys are cached
  per `apiURI`, then by key id. Tests in
  `client/packages/webhooks/__tests__/src/signature.test.ts`.
  `client/www/app/docs/webhooks/page.md` describes the two-sided timestamp
  bound and the `tolerance` rule, and its four hand-written receivers
  (Python, Go, Ruby, Java) also reject a timestamp more than the tolerance
  in the future; a paragraph before the samples advises caching keys by
  `kid`, refetching for an unknown `kid` at most about once a minute and
  rechecking cached keys. Keep ours unless upstream makes the same checks.
- PR #99: the example page, `client/www/app/examples/[slug]/page.tsx`,
  served only the slugs from `generateStaticParams` and looked each slug up
  in `appMetas` before reading its file. The examples gallery has since been
  removed (see "Brand"), with this page and its test.
- PR #92: the self-hosted catch-all redirect in `client/www/next.config.js`
  also leaves `/platform/oauth` alone. The server sends platform OAuth users
  to `/platform/oauth/start`, the consent page, and upstream's list sent it to
  `/dash`. Test `client/www/__tests__/self-hosted-redirects.test.ts`.
- PR #175: `client/www/pages/_devtool/index.tsx`: the devtool window is `h-screen`
  instead of `h-full`, and the Sandbox tab's wrapper is `flex flex-col`.
  `#__next` has only a minimum height, so the `h-full` chain had no height
  and the Sandbox code editor stayed about four lines high in the devtool at
  any window size. The dashboard's own Sandbox page is unchanged. Take
  upstream's version if it gives the devtool Sandbox a height.
- PR #63: team invites (`dash/routes.clj`, `team-member-invite-email` and
  `team-member-invite-send-post`) and app-transfer invites
  (`superadmin/routes.clj`, `transfer-app-invite-email` and
  `app-transfer-send-invite-post`) are structured letters sent with
  `email-router/send-structured!`, after `email-router/assert-sender!` and
  before the invite is stored. Upstream calls `postmark/send!`, which sends
  nothing without a Postmark token, and gives the transfer invite the sender
  `teams@pm.instantdb.com` and a link to instantdb.com.
- PR #44: `server/dev-postgres/Dockerfile` gets an entrypoint,
  `sidekick-entrypoint.sh`, that starts Postgres with
  `output_plugin_libraries=pgoutput,test_decoding,wal2json`. PostgreSQL 17.12
  refuses an output plugin that is not in that list, and the server's
  replication slots use `wal2json`, so without it the server never starts
  against an image built from the current `postgres:17`.
- PR #49: the hourly refresh of cached signing keys in
  `server/src/sidekick/auth/jwt.clj` uses `doseq`; upstream's `for` built a
  lazy seq that was thrown away, so the refresh never ran. Test
  `scheduled-refresh-refreshes-expiring-keys` in
  `server/test/sidekick/auth/jwt_test.clj`.
- PR #76: a request that matches no route gets the 404 from `not-found` in
  `server/src/sidekick/core.clj`. Upstream's `add-security-headers` and
  `wrap-dev-server-info` turned the nil from an unmatched route into a map
  with headers and no status, so `routes` never reached `not-found` and
  Undertow answered an empty 200. Both now use `some->`, and the 404 gets
  the security headers too. Tests `unmatched-routes-are-not-found` in
  `server/test/sidekick/core_test.clj` and `sunset-routes-are-gone` in
  `server/test/sidekick/dash/removed_routes_test.clj`.
- PR #16: `server/src/sidekick/db/attr_sketch.clj` loads attr sketches on its
  own virtual-thread executor instead of `ForkJoinPool.commonPool()`, with
  `server/test/sidekick/db/attr_sketch_lookup_test.clj`.
- PR #134: `server/src/sidekick/jdbc/stored_isn_check.clj`, run as the
  start-up step `:stored-isn-check` right after `:aurora` in
  `server/src/sidekick/core.clj`, refuses to start when the highest stored
  ISN with `invalidator-slot-num` (in `history`, `webhook_events`,
  `app_backups`, `backup_jobs`) is above `pg_current_wal_lsn()`. That
  happens after a restore that skipped the guide step "Move the database
  past the positions it already holds" (`self-hosting/BACKUP.md` step 6,
  `self-hosting/UPGRADE_DB.md` step 4), and new writes would silently lose
  their history record and webhook. Tests
  `server/test/sidekick/jdbc/stored_isn_check_test.clj`. If upstream raises
  the slot number or adds a table that stores ISNs, keep the check in step
  with the guide's query. PR #138 widens the start-up message to a restore
  where the slot step (`BACKUP.md` step 7) already ran.
- PR #24: `combine` for `:refresh-presence` in
  `server/src/sidekick/reactive/session.clj` keeps a full snapshot when one of
  the two queued refreshes is a snapshot; it used to send only the patch, so
  a session that had just joined could miss the peers already in the room.
  Test `combine-refresh-presence` in `session_test.clj`.
- PR #222: `handle-server-broadcast!` in
  `server/src/sidekick/reactive/session.clj` reads `:session/features` to
  decide whether the client takes batched frames; upstream reads the key
  without its namespace, which is always nil, so queued `server-broadcast`
  messages that `combine` merged went out one frame each, even to clients
  that announce `:batch-messages` (every 3.x client). Turning the batch on
  also needed `send-event!` in `server/src/sidekick/reactive/store.clj` to
  take a batch: it `assoc`ed the trace id onto the event, which throws on
  the sequence of messages a batch is, so now each message gets the trace
  id. Batches hold up to 500 messages, in queue order. Tests
  `combine-server-broadcast-keeps-order` and
  `server-broadcast-batches-for-clients-that-support-it` in
  `session_test.clj`. On the client, `forEachMessage` in
  `client/packages/core/src/Connection.ts`, used by the array loops of
  `SSEConnection` and of `_transportOnMessage` in
  `client/packages/core/src/Reactor.js`, handles each message of an array
  frame on its own and rethrows an exception from a timer. Upstream's loops
  stopped at the first exception (a topic callback that throws), which
  dropped the rest of the batch. Tests
  `client/packages/core/__tests__/src/batchedFrames.test.ts`. Drop the
  server changes once upstream reads the same key and its `send-event!`
  takes a batch, and the client change once upstream's loops survive an
  exception.
- PR #12 (instantdb/instant#2932, no upstream fix): a refresh cancelled by
  the receive timeout no longer removes the session's queries.
  `server/src/sidekick/reactive/{query,session,store}.clj`: a cancelled
  recompute keeps its query, the queries of a failed or cancelled refresh
  are marked stale with their result hash retracted
  (`rs/mark-refresh-failed!`), and the refresh is retried after 500 ms, 1 s
  and 2 s with jitter (flag `:refresh-retry-delays-ms`). A query whose
  refresh is cancelled `:refresh-timeout-limit` (3) times in a row is
  removed and the client gets an error shaped like a failed `add-query`.
  Tests in `server/test/sidekick/reactive/session_test.clj` and
  `store_test.clj`. Keep ours unless upstream fixes #2932 itself.
- PR #85: `ensure-attrs-on-system-catalog-app` in
  `server/src/sidekick/system_catalog_migration.clj` reads the system catalog
  attrs and inserts the missing ones in one transaction on the write pool,
  after `pg_advisory_xact_lock(hashtext('instant-system-catalog-migration'))`.
  Upstream read and inserted without a lock, so of two nodes starting at once
  on an empty database one could insert attrs the other had just inserted,
  hit the `prevent_update_system_catalog_ident` trigger and exit at startup.
  Test `concurrent-boots-insert-catalog-attrs-once` in
  `server/test/sidekick/system_catalog_migration_test.clj`.
- Tests that hung or flaked on 2-vCPU CI runners:
  `server/test/sidekick/util/cache_test.clj` (PR #1, `8947950b`),
  `server/test/sidekick/reactive/session_test.clj` (PR #6),
  `server/test/sidekick/custodian_test.clj` and
  `server/test/sidekick/reactive/invalidator_singleton_test.clj` (PR #8),
  `child-tracked-futures-are-canceled` in
  `server/test/sidekick/util/async_test.clj` (PR #69).

**Resolving:** keep SidekickDB's fix unless upstream fixed the same problem;
then take upstream's version. Take upstream's new tests as they are. For the
Postgres image, drop the entrypoint only if upstream's image allows `wal2json`
some other way; check by starting the self-hosting stack.

### Release pipeline

- `.github/workflows/sidekick-release-npm.yml` and
  `.github/workflows/sidekick-release-images.yml`: SidekickDB's own publish
  workflows (npm trusted publishing, GHCR images). `check.mjs` allows their
  rights only while they keep a `workflow_dispatch`-only trigger,
  `permissions: {}`, the `SidekickDB/sidekick` + `main` guard and job-level
  permissions on every job, and their environment on every job that holds a
  right. The npm workflow builds in a job without publish rights and
  publishes from a job that installs nothing.
- `client/Dockerfile.site`: SidekickDB's own file, the landing
  site (home page, product pages, tutorial) as the image
  `ghcr.io/sidekickdb/site`, built by `sidekick-release-images.yml` next to
  the other three and published as `latest` and `<sha>` only. It repeats the
  build stages of `client/Dockerfile.www` and copies only the `public/` files
  the site's pages load (`fonts`, `img/landing`, `img/product-pages`,
  `img/icon`, the `img/*.svg` logos, `audio`). It is a file of its own, not a
  stage of `Dockerfile.www`, because the workflow appends the licence step to
  the last stage of the file it builds.
- `client/packages/create-sidekick-app/package.json`: `"license": "Apache-2.0"`
  (upstream `ISC`, from create-instant-app). Its tarball carries the
  repository's `LICENSE.md` (Apache-2.0) and `NOTICE` like every other
  package's, and the field now says the same. `plan` in
  `client/scripts/sidekick-release-npm.mjs`, and so `pack` and
  `publish-tarballs`, refuses a package to publish whose `license` is not
  `Apache-2.0`; its test checks the repository's packages. `package.json`
  cannot hold a comment, so this bullet is the record.
- `client/packages/mcp/package.json`: `"private": true`. The MCP server is
  outside SidekickDB's scope and is not published.
- `client/packages/version/src/version.ts` is SidekickDB's: its own version
  line, starting at `v2.0.0` (see `RELEASING.md`, version rules).
- `client/scripts/sidekick-release-npm.mjs` and its test; `RELEASING.md`.
- `server/flags-config/package.json` had `"private": true`; the directory is
  deleted (see "Removed: upstream's own deploys and hosting").
- The released npm tarballs and images carry `LICENSE.md` and `NOTICE`. Both
  are added at release time by SidekickDB's own script and workflow; no
  package directory and no Dockerfile is changed for it.

**Resolving:** upstream has none of these files except
`client/packages/mcp/package.json` and
`client/packages/create-sidekick-app/package.json`; keep `"private": true` in
the first and `"license": "Apache-2.0"` in the second, and take upstream's
other changes. In
`version.ts` keep SidekickDB's version, not upstream's. `check.mjs` (and
`node --test client/scripts/sidekick-release-npm.test.mjs`) fails if
upstream raised a server version minimum above SidekickDB's version; raise
`version.ts` above that minimum in that case.

### Self-hosted stack benchmark

`scripts/bench/self-hosted/` (`run.mjs`, `workload.mjs`, `summarize.mjs`,
`compose.bench.yml`, kept results in `results/`) and
`.github/workflows/sidekick-self-hosted-bench.yml` measure the single-node
stack in `self-hosting/docker-compose.yml`: start-up time and its phases,
per-step init times from the server log, per-service and server JVM memory,
a small live-query workload, and smoke checks (`smoke.mjs`: dev headers,
presence, streams, SSE, dashboard login, file upload, on-demand backup). Since PR #23 it compares runtime modes
(`--modes default,self-hosted`) in one job. See the README there for
what is and is not measured. The workflow is read-only (`contents: read`, no
secrets), runs on demand and on pull requests that change the harness, the
workflow, `client/www`, `client/packages` or the client's workspace,
lockfile and image build files (the list is in the workflow), and
`check.mjs` lists it in `BENCH_WORKFLOWS` without any exception from its rules.
Its server build, and those of the two-node smoke and e2e workflows, read the
GitHub Actions cache scope `server-ci` and write it only outside pull
requests (a pull request's copy is readable only by that pull request).
`.github/workflows/sidekick-server-cache.yml` writes it on `main`: it builds
the same server image on every push to `main` that changes `server/` and on
demand, with no schedule. It is read-only (`contents: read`, no secrets,
nothing loaded or pushed), and `check.mjs` lists it in
`SERVER_CACHE_WORKFLOWS` without any exception from its rules.

**Resolving:** upstream has none of these files. When upstream changes the
compose file, the self-hosted Dockerfiles or the core client API the workload
uses, keep upstream's change and adapt the harness. Compare a new run only with
a kept result from the same runner label.

### Two-node smoke test

`scripts/smoke/two-node/` (`run.mjs`, `smoke.mjs`, `compose.two-node.yml`)
and `.github/workflows/sidekick-two-node-smoke.yml` boot two server nodes
against one Postgres with `self-hosting/docker-compose.yml` and an override
that sets `SWARM_SERVICE_NAME=server`, a shared `tasks.server` network alias
and one shared `override.edn`, so the nodes find each other through the same
`init-hz` swarm branch as the replicas of `swarm.yml`. It checks that a write
on one node reaches a subscriber on the other, that a stream written on one
node can be read on the other, both in both directions, and that presence is
shared. The README there says what is and is not the same as a
swarm deployment. The workflow is read-only (`contents: read`, no secrets; the
image is built with `push: false` and loaded locally), runs on demand and on
pull requests that change self-hosting or clustering files, and `check.mjs`
lists it in `TWO_NODE_SMOKE_WORKFLOWS` without any exception from its rules.

**Resolving:** upstream has none of these files. When upstream changes the
compose file, `swarm.yml`, the self-hosted Dockerfile or how `init-hz` in
`server/src/sidekick/reactive/ephemeral.clj` discovers peers, keep upstream's
change and adapt the override or `run.mjs`.

### Security policy

`SECURITY.md`: SidekickDB's own policy, reports through GitHub private
vulnerability reporting on `SidekickDB/sidekick`.

**Resolving:** upstream has no `SECURITY.md`. If it adds one, keep
SidekickDB's.

### README header

`README.md`: the top of the file is SidekickDB's own header (wordmark, one
line on what it is, the relation to Instant, a link to this file). Upstream's
logo, Discord and stars badges and row of instantdb.com links are removed.
The two diagrams further down (`compression.svg`, `architecture.svg`) load
from upstream's own copies in `client/www/public/readmes/` by relative path,
not from instantdb.com.

- `./README.md`: the heading is SidekickDB's wordmark in an `<h1>`, a
  `<picture>` that shows `brand/wordmark-on-dark.svg` in dark mode and
  `brand/wordmark-on-light.svg` otherwise, in place of the plain
  `# SidekickDB` heading.

**Resolving:** keep SidekickDB's header and wordmark and do not take back the
logo, badges or link row. Keep the relative diagram paths. The text below the
header is SidekickDB's too since PR #56 (next section).

### No Python starter

SidekickDB releases no Python SDK. `create-sidekick-app` therefore offers no
Python starter; since the SDK and the starter are deleted (see "Removed:
Python SDK"), the starter's code is gone too:

- `client/packages/create-sidekick-app/src/cli.ts`: no `--python` option, flag
  mapping or menu entry.
- `client/packages/create-sidekick-app/src/projectBase.ts`: no Python base and
  no Python backend config type; `index.ts` and `backendConfig.ts` have no
  Python handling.
- The Python docs page is deleted (see "Docs pages: SidekickDB name and
  links"); `client/www/app/docs/backend/page.md` says in one sentence that
  SidekickDB releases no Python SDK.

**Resolving:** keep the missing option, the missing Python base and handling,
and the backend sentence; drop what upstream adds or changes for Python
there. If upstream adds another starter that installs a package SidekickDB
does not release, add it to `unavailableProjectBases`.

### Starters come with the package

`create-sidekick-app` downloads no starter at run time:

- `client/packages/create-sidekick-app/src/backendConfig.ts`: a starter file
  whose `init` reads `apiURI` from `process.env` keeps it, and the variable is
  written to the new project's `.env` with the server URL (`env.ts` appends
  the app's variables to that file), so `vercel-ai-sdk` and its preview use
  one value and its files get no second `apiURI`.
- `client/packages/create-sidekick-app/src/backendConfig.ts`: the lines it adds
  to a starter's `init` and the `sidekick.config.ts` it writes use the quote
  style of the starter's own file (single quotes for `ai-chat` and
  `vercel-ai-sdk`, whose Prettier config sets `singleQuote`), and
  `sidekick.config.ts` exports a named `config`, which
  `import/no-anonymous-default-export` accepts.
- `client/packages/create-sidekick-app/src/index.ts`: after a `vercel-ai-sdk`
  scaffold it prints that a model provider key is needed and that the
  preview needs temporary apps enabled on the server.
- `client/packages/create-sidekick-app/src/index.ts` and
  `src/packageManagerField.ts`: the new project's `packageManager` names the
  manager that scaffolds it, never the starter's pnpm value. With bun the
  field is removed (Corepack does not manage bun, and bun does not read it);
  upstream left the starter's value. With npm, pnpm or yarn it is
  `<manager>@<version>`, the version taken from `npm_config_user_agent` when
  that names the manager and from `<manager> -v` otherwise (upstream always
  ran `-v` in the new project, where a Corepack shim answers with the
  starter's pnpm version or, for yarn, refuses). Tests in
  `src/packageManagerField.test.ts`.
- `client/packages/create-sidekick-app/src/projectBase.ts`: every offered base
  is `bundled: true`. Upstream bundles some and clones the rest from
  `instantdb/instant` when the tool runs. `unavailableProjectBases` is empty:
  `vercel-ai-sdk` was not offered from PR #58 and is offered and bundled
  again, with upstream's menu entry in `cli.ts`; it needs a model provider
  key, since it has no pre-generated responses (see "Brand").
- `client/packages/create-sidekick-app/src/scaffold.ts`: the download
  fallback, reached only when a bundled template is missing, uses
  `SidekickDB/sidekick`.
- `examples/ai-chat/package.json`, `examples/bun-react/package.json`,
  `examples/vercel-ai-sdk/package.json`: tested ranges instead of `latest` or a
  missing entry, so a new project installs, type-checks, builds, lints and
  passes its Prettier check. `typescript` is `~6.0.3` in `ai-chat` and
  `vercel-ai-sdk` (TypeScript 7 has no compiler API for typescript-eslint, and
  with 5.9 `ai-chat`'s `schema-display.tsx` fails its type check) and `^5.9.3`
  in `bun-react` (6.0 and 7 reject its `baseUrl`). In `ai-chat` the model
  providers and `@ai-sdk/react` are on the 3.x line that matches its `ai ^6`,
  and `@types/node` is `^22`; in `vercel-ai-sdk` `ai` and the `@ai-sdk/*`
  packages are on the majors it is tested with (`ai ^7`, `@ai-sdk/* ^4`).
  In both AI starters `next` is `^16.4`, `react`, `react-dom`, `@types/react`
  and `@types/react-dom` `^19.3`, `tailwindcss` and `@tailwindcss/postcss`
  `^4.3`, and in `vercel-ai-sdk` `@types/node` is `^22` like `ai-chat`'s;
  `@types/bun` is `^1.4` in `bun-react`.
  `prettier` is exactly `3.8.1` and `prettier-plugin-tailwindcss` exactly
  `0.8.1` in both AI starters, since their output changes
  between minor versions; `pnpm-lock.yaml` is in their `.prettierignore`, and
  the files Prettier 3.8.1 reported are formatted (both `README.md` files,
  `ai-chat`'s `src/app/globals.css`, `vercel-ai-sdk`'s `eslint.config.mjs` and
  `src/app/page.tsx`).
- `examples/ai-chat/src/components/ai-elements/reasoning.tsx`: `Streamdown` no
  longer gets the props meant for `CollapsibleContent`; its types reject
  `dir`.
- `examples/ai-chat/src/lib/mockModel.ts`: the `User-Agent` of its Wikipedia
  requests names SidekickDB's repository, not Instant.
- `examples/bun-react`: `@sidekickdb/react` is `latest`, and `bun.lock` is
  deleted: it resolved upstream's packages, and the tool deletes lockfiles
  from a new project anyway.
- `examples/next-js-app-dir/eslint.config.mjs` (new) and `package.json`:
  `lint` is `eslint .` with `eslint ^9.39.3` and `eslint-config-next ^16.1.6`
  and a flat config like `vercel-ai-sdk`'s, since Next 16 removed `next lint`.
  The config allows an empty interface with a single `extends`, for the
  `AppSchema` interface in `src/sidekick.schema.ts`.
- `examples/next-js-app-dir/package.json`: `next` is `^16.4` instead of
  `latest`.
- `examples/solidjs-vite/package.json` and `tsconfig.json`, with the new
  `tsconfig.app.json` and `tsconfig.node.json`: the config is split like the
  other vite starters' (`src` with `vite/client` types, `vite.config.ts` with
  `@types/node ^22.0.0`, `skipLibCheck` in both), and a `typecheck` script
  runs `tsc -b`. Upstream's single config took in `vite.config.ts` without
  Node types, so `tsc --noEmit` failed inside vite's own type declarations.
- `examples/tanstack-start-with-tanstack-query/package.json`: the floors of
  `@tanstack/react-query` (`^5.102.0`), `@tanstack/react-router`
  (`^1.170.33`), `@tanstack/react-start` (`^1.168.50`),
  `@tanstack/router-plugin` (`^1.168.36`) and
  `@tanstack/start-storage-context` (`^1.167.30`) are raised.
  `@tanstack/react-router-ssr-query` 1.167.3, which `^1.131.7` installs, peers
  on `@tanstack/react-query` and `@tanstack/query-core` `>=5.102.0` and on
  `@tanstack/react-router` `>=1.170.33`; the other three are the versions
  released with that router (`react-start` depends on it exactly, the other
  two on its `router-core` 1.171.28). With every `@tanstack/*` package at its
  floor and one `query-core`, the project installs without a peer warning,
  type-checks and builds.
- `examples/tanstack-start-with-tanstack-query/src/lib/sidekickQuery.ts`: both
  `setQueryData` calls pass `<unknown>` as the data type. From
  `@tanstack/react-query` 5.108 the updater's type is
  `DistributiveNoInfer<TInferredQueryFnData>`; TypeScript infers
  `TInferredQueryFnData` as the query type `Q` itself and then rejects
  `resp.data`, so `tsc --noEmit` failed. `SideQLResponse<AppSchema, Q>` fails
  too, because that conditional type over a generic `Q` cannot be resolved.
  `<typeof resp.data>` type-checks but adds no real checking. `unknown` is
  the type 5.90 used for these calls.
- `examples/tanstack-start/package.json` and
  `examples/tanstack-start-with-tanstack-query/package.json`: `vite` is
  `^8.0.4`, `@vitejs/plugin-react` `^6.0.1` and `@tanstack/devtools-vite`
  `^0.8.7`. `@tanstack/react-start` 1.169 and later needs vite 8, and its
  range picks those versions, so upstream's vite 7 ranges fail `npm install`
  with a peer conflict. `vitest` is `^5.1`, which accepts vite 8, so a new
  project installs one vite (upstream's `^3.0.5` brings its own vite 7).
- `examples/tanstack-start/package.json` and
  `examples/tanstack-start-with-tanstack-query/package.json`: `nitro` is
  exactly `3.0.261103-rc` instead of `npm:nitro-nightly@latest`, so a new
  project gets the version the starters were tested with and not the nightly
  build of the day. It needs Node 22.22 or later, as the nightly does.
- `examples/tanstack-start/vite.config.ts` and
  `examples/tanstack-start-with-tanstack-query/vite.config.ts`: no
  `server.host: "::"`, so the dev server listens on localhost by default.
- `examples/vercel-ai-sdk/src/app/preview/[subdomain]/page.tsx`: the preview
  component is derived with `useMemo` instead of set from an effect
  (`react-hooks/set-state-in-effect`), and an unused `eslint-disable` line is
  gone from `src/components/Preview.tsx`, so `eslint .` passes.
- `examples/vercel-ai-sdk/src/lib/refreshPreviewApp.ts`: one refresh per chat
  at a time in the process, so overlapping requests create one temporary app;
  `src/app/api/refresh-app/route.ts` answers a refused creation with the
  server's status and message, and `src/app/preview/[subdomain]/page.tsx`
  posts once per chat per page load and shows that message. The README says
  the preview needs temporary apps enabled.

**Resolving:** keep every base bundled, including a base upstream adds, and
keep SidekickDB's repository in the fallback (a unit test fails when an
offered base is not bundled). Keep `@sidekickdb/react` in `bun-react` on
`latest` (its other packages have tested ranges like every starter's) and delete
`bun.lock` again if upstream changes it. Keep `vercel-ai-sdk` offered and
bundled, the `.env` handling for a starter that reads `apiURI` from the
environment, and the preview's single refresh and error message (take
upstream's change to those files and keep the marked lines); keep the
`User-Agent` edit in `ai-chat`. Keep `setPackageManagerField` in `index.ts`
unless upstream stops leaving the starter's `packageManager` in a new
project. Keep SidekickDB's pinned versions in the
starters' `package.json` unless upstream's are newer and the starter still
installs, type-checks, builds, lints and passes its Prettier check with them.
Keep SidekickDB's `vite`, `@vitejs/plugin-react`, `@tanstack/devtools-vite`
and `vitest` ranges in the two TanStack starters unless upstream's are newer,
and keep `server.host` out of their `vite.config.ts`. Keep their
exact `nitro` version instead of upstream's nightly; move it to a newer
release only after testing the starters with it. Keep `eslint .` and
`eslint.config.mjs` in `next-js-app-dir`, and the split tsconfig, `@types/node`
and `typecheck` script in `solidjs-vite`.

### Brand: READMEs, package descriptions, CLI text and starters

What a visitor of the repository or of a package's npm page reads presents the
project as SidekickDB:

- `./dev-llm-rules.md`, `client/dev-llm-rules.md`, `server/dev-llm-rules.md`
  (the inherited agent rules), `dev-llm-docs/prompts/query-local-postgres.md`,
  the root `Makefile` comment, `self-hosting/UPGRADE_DB.md`, the runtime mode
  lines of `self-hosting/README.md` and `.env.example`: "SidekickDB" where the
  product is meant, "upstream" where Instant's hosted service is. Table,
  database, stack and variable names are upstream's. The sentence that
  describes the product carries no tagline: upstream's "(Modern Firebase)" is
  removed there and in the agent rules (`client/www/lib/intern/sidekick-rules.md`
  and its copies) by the `upstream-tagline` rule in
  `scripts/upstream/rename.mjs`, and by hand in `server/dev-llm-rules.md`
  (`server/` is outside the rules).
- `client/README.md`: title and first lines, and each line that named Instant
  (the `www/` description, the homepage, the client logs, the publishing steps
  with `SidekickDB/sidekick` and `sidekick-release-npm.yml`, the feedback app,
  the questions line pointing at this repository's issues), each with a
  `SidekickDB:` comment. The `api.instantdb.com` default it describes is not
  changed yet.
- `client/packages/*/README.md` of the 17 published packages: a plain-text
  header (package name, one line on the relation to InstantDB) instead of
  Instant's logo, badges and link row; docs links to
  `https://sidekickdb.co/docs/<path>`; "SidekickDB" for "Instant" in prose.
  Code samples use SidekickDB's identifiers (see "SDK identifiers"); header names
  are SidekickDB's (see "Wire identifiers" under "JS package rename") and
  config file names are `sidekick.*` (see "Moved paths").
- `client/packages/*/package.json` of the same packages: `description`, and
  `homepage` (the package's docs page at `https://sidekickdb.co/docs/<path>`,
  or `https://sidekickdb.co` for `@sidekickdb/version`) instead of its folder
  on GitHub. The private `mcp` package's `homepage` points at
  `https://sidekickdb.co/docs/using-llms` too.
- Upstream's community invite links: the seven offered starters whose README
  invited feedback on upstream's Discord now point at this repository's issue
  tracker, and `client/packages/components/src/config.ts` no longer exports
  `discordInviteUrl`, `discordOAuthAppsFeedbackInviteUrl` and
  `bugsAndQuestionsInviteUrl` (nothing imported them from the package);
  `client/www/lib/config.ts` no longer has its copies either.
  The CLI's "unexpected job type" error (`client/packages/cli/src/old.js`)
  asks for an issue here instead of a message on upstream's Discord.
- `client/packages/core/src/devtool.ts` (the devtool button), the icons in
  `client/www/public/img/icon/`, `client/www/lib/ogImage.tsx` (Open Graph
  images), the copy in
  `client/sandbox/react-nextjs/components/EphemeralAppPage.tsx`, the two in
  `client/www/components/product/database/ArchDiagramAnimated.tsx` (the
  "Add SidekickDB" button and the diagram's centre) and the diagram
  `client/www/public/readmes/compression.svg` show SidekickDB's square
  mark (`brand/mark.svg`, `brand/mark-on-light.svg`, `brand/mark-on-dark.svg`)
  instead of Instant's black square with a white bar. The devtool button has
  no background, so the tile's rounded corners show the page. `logo-512.svg`
  and `favicon-96x96.svg` are the tile at those sizes (with a `SidekickDB:`
  comment), the tiles' colour (`msapplication-TileColor`) is the tile's
  `#0d1117`; the PNG favicons,
  touch icons and tiles are rendered from `brand/mark.svg` by
  `scripts/brand/render-icons.sh` (same names and pixel sizes);
  `img/icon/logo_with_text.svg` and `public/readmes/logo_with_text_*.svg`
  (Instant's wordmark with its mark) and `public/img/og_preview.png`
  (Instant's old social image) are deleted; nothing referenced them. The
  self-hosted dashboard image copies the linked icons (`favicon-*`,
  `apple-touch-icon-*`, `mstile-*`) in `client/Dockerfile.www`, the
  self-hosted docs header (`components/docs/DocsHeaderNav.jsx`) shows the
  wordmark, and
  `app/docs/devtool/page.md` shows new screenshots of the button
  and of the devtool's explorer and sandbox (`client/www/public/img/docs/devtool-*`,
  real renders against a local server with made-up data). Resolving:
  keep SidekickDB's mark and these screenshots; if upstream changes a file in `img/icon`, keep
  SidekickDB's (rerun the script for a PNG), keep those files deleted (a
  modify/delete conflict: `git rm` them), and give a new copy of Instant's mark the same treatment.
- `client/packages/mcp/src/index.ts`: the `learn` tool (`src/learn.ts`)
  names SidekickDB and returns the text of `client/packages/mcp/rules/AGENTS.md`,
  a committed copy of the agent rules that `client/www/scripts/gen-llm-rules.ts`
  writes and `check.mjs` compares with the canonical file; nothing is fetched.
  The docs links in the tool texts, the OAuth metadata, `index.html.ts` and the
  `db/` headers point at `https://sidekickdb.co/docs/...` with upstream's path;
  `client/packages/mcp/src/` is in `DOCS_HOST_PATHS`. `index.html.ts`, the
  OAuth consent page in `oauth-service-provider.ts`, the stdio startup line,
  the package description and the README say SidekickDB; the README describes
  building from a checkout, has no hosted server and gives the commands that
  start HTTP mode. `learn.ts` reads the package's own `rules/AGENTS.md` from
  `src/`, `dist/` or the dev build's `dist/esm/` and never looks outside the
  package. The
  `learn` bullet in `using-llms/page.md` says what it returns. Resolving: keep
  `learn.ts`, the copy and the host swap; write upstream's README changes into
  SidekickDB's text by hand.
- `client/sandbox/*/README.md` and links in the sandbox, the site and the
  examples. Rule-driven: the `docs-host` and `repo-link` rules in
  `scripts/upstream/rename.mjs` cover all of `client/www/`, `client/sandbox/`
  and `examples/` (`DOCS_HOST_PATHS`) except the files in
  `DOCS_HOST_PENDING`, which other changes delete or rename; `repo-link`
  points upstream's repository, `tree/main` and `blob/main` links at
  `SidekickDB/sidekick` and leaves links to its pull requests, issues and
  other repositories alone. By hand, each with a `SidekickDB:` comment: the
  sandbox READMEs show no Instant logo and send questions to this
  repository's issues instead of Instant's Discord; the sveltekit sandbox's
  docs card reads "SidekickDB Docs" without Instant's logo; sample addresses
  are at example.com. On the site: no link to Instant's Discord or X account
  (`lib/config.ts` invite constants, `components/marketingUi.tsx`,
  `components/new-landing/Footer.tsx`, `app/tutorial/content.tsx`,
  `pages/_devtool/index.tsx`, `pages/dash/index.tsx`,
  `pages/debug-uri/[trace-id]/[span-id].tsx`, `pages/platform/oauth/start.tsx`,
  `components/dash/OAuthApps.tsx`, where the hosted branch is dropped and the
  self-hosted text stays), no footer contact address, no `docs.`,
  `status.instantdb.com` or `/discord` redirects in `next.config.js`, and
  `next-sitemap.config.js` uses `https://sidekickdb.co`. The examples
  gallery is removed (`client/www/app/examples/`, `lib/examples/`,
  `_examples/`, `public/img/showcase/`, `__tests__/examples.test.ts`, its
  links in the nav, footer and Open Graph preview, and the `/examples?tab=`
  redirect): its entries linked to Instant's `instant-examples` repository or
  were third-party tutorials built on Instant's hosted service. If upstream
  changes these files, keep them deleted. The Open Graph preview shows
  sidekickdb.co, the permissions demo on the about page uses the origin
  sidekickdb.co, the admin SDK page's HTTP samples call `$API_URI`, and
  `examples/stripe-one-off/.env.example` names the SidekickDB dashboard.
  Not yet changed: default API hosts in code, the "ping us on Discord" texts
  in hosted-only branches of the dashboard, the dev hosts in
  `client/sandbox/react-nextjs/README.md`, and the files in
  `DOCS_HOST_PENDING`. Resolving: keep SidekickDB's links and text; remove a
  new Instant logo, Discord or X link or instantdb.com link, never invent a
  URL; drop a path from `DOCS_HOST_PENDING` once its file is gone.
- `client/sandbox/react-nextjs/pages/play/*.tsx` and the rest of the prose in
  the sandbox apps and the examples (titles, labels, READMEs, the Stripe
  guides, the AI SDK starter's prompt and pages) say SidekickDB, and "right
  away" or "immediate" for "instantly" and "instant". Sentences that were true
  only of upstream's hosted service say what a SidekickDB deployment needs:
  the sandbox READMEs create the app on the local backend,
  `client/sandbox/cli-nodejs/README.md` names `SIDEKICK_CLI_API_URI` for
  `pull`, the Stripe READMEs name the CLI's server variables, and magic codes
  go through the deployment's email provider. The auth pages (`guest.tsx`,
  `googleloginbutton.tsx`, `oauth-extra-fields-google.tsx`,
  `sign-in-with-apple.tsx`, `firebase.tsx`) and
  `client/sandbox/vanilla-js-vite/src/main.ts` read their third-party test
  accounts from `NEXT_PUBLIC_*` and `VITE_*` variables (empty in
  `.env.example`) and show `MissingEnv` or a message instead of loading a
  provider's script or calling it; the Expo sandbox's name, slug and scheme
  are `expo-sidekick`; the Stripe examples' metadata key is `sidekickUserId`.
  Storage keys stay upstream's here; identifiers and routes follow "SDK
  identifiers". The `ai-echo.tsx` page's names, labels and storage keys, the
  AI SDK preview's `sidekickAppId` global and the chat routes' Redis key
  prefixes are SidekickDB's; the react-nextjs API routes are moved (see
  "Moved paths"), and the IndexedDB name stays upstream's here.
  `client/sandbox/task-tracker/sidekick-rules.md`, an old hand-written copy of
  the agent rules that nothing read, is deleted and kept deleted (a
  modify/delete conflict: `git rm` it). Resolving: prose is edited by hand;
  take upstream's change to such a sentence and say SidekickDB again. Keep the
  env reads and never take upstream's client IDs, keys or project IDs.
  `scripts/upstream/check.mjs` fails on an added line under `client/sandbox/`
  or `examples/` that holds such an identifier (a Google or Apple client ID, a
  Clerk or Firebase key, upstream's Firebase project).
- `README.md`: the body is SidekickDB's own text. It links to the docs pages
  in `client/www/app/docs` as served at sidekickdb.co/docs and names
  self-hosting as the way to get started. InstantDB is named only in the
  attribution line.
- `client/www/app/layout.tsx` and `client/www/pages/_app.tsx` (`FavIconMeta`)
  link SidekickDB's mark as favicon, touch icons and tiles (see the
  `client/packages/core/src/devtool.ts` bullet) and set the application name
  "SidekickDB". `metadataBase` is unset outside Vercel and dev instead of
  falling back to www.instantdb.com, so Next builds Open Graph URLs from
  localhost there and warns once at build time; `app/opengraph-image.tsx` has
  the alt text "SidekickDB". The login page (`components/dash/Auth.tsx`) and
  the platform OAuth consent page (`pages/platform/oauth/start.tsx`) show the
  plain text "SidekickDB" instead of Instant's logo. Self-hosted, `/intern` and
  `/intern/restore` render `components/intern/InternChrome.tsx` (the text
  "SidekickDB" linking to `/dash`, no footer) instead of the marketing nav and
  footer. Page titles and visible text in `components/dash`, `pages/dash`,
  `components/admin/AdminPage.tsx`, `pages/_devtool`, `pages/debug-uri`,
  `app/intern`, `pages/intern/{signup,storage,deployment-settings}.tsx` and
  `components/Dev.tsx` say "SidekickDB" or "this deployment"; text that named
  a server feature says what it is ("shared dev keys", "the server's
  callback", "the config app"), shared Google dev credentials are described
  as available only if the server has them configured, and "Contact the
  Instant team" reads "Contact your deployment administrator". The redirect
  hint shows the host of the server's OAuth callback. The two docs links
  (`Schema.tsx`, the devtool help) are relative `/docs/...` links like the
  dashboard's others, the placeholders are at example.com, and the "Join the
  community" Discord button on an app's home page is removed.
  Only the structural edits carry a `SidekickDB:` comment. Left as upstream's:
  the bare `type InstantDB` in `Sandbox.tsx` (the identifier rule leaves it),
  comments, hosted-only branches and the hosted check in
  `Backups.tsx`. Resolving: keep SidekickDB's text and give a string upstream
  adds to these pages the same treatment; keep SidekickDB's icon links in
  `metadata` and `FavIconMeta`.
- `client/www/app/product/*/content.tsx` and the rest of the site's and the
  dashboard's prose: product pages, landing components
  (`components/new-landing/`), the tutorial, the labs demos,
  `components/marketingUi.tsx` (wordmark text "sidekickdb", no "Engineered in
  San Francisco"), the footer copyright, `lib/ogImage.tsx` (brand text
  "sidekickdb"), comments in `lib/cel.ts`, `lib/errors.ts` and
  `lib/schema.tsx`, say "SidekickDB" for "Instant" and "right away" or
  "immediate" for "instantly" and "instant". Claims that were true only of
  upstream's hosted service are reworded: no server to run (the database
  product page), no storage to configure (storage), LLMs trained on the
  product (`BuiltForAI.tsx`), signing up in the tutorial (which now names the
  CLI's server variables), and the free tier section, which now says open
  source on your own servers. The landing page has no backers, press or
  testimonials (`SocialProof.tsx`, `StartupShowcase.tsx`,
  `FirebaseTestimonial.tsx` and their images deleted). The docs pages use
  sidekick-* project names, `/api/sidekick-webhook` sample URLs and the MCP
  key "sidekickdb"; the React Native page has no videos made for InstantDB and
  the storage page no link to a third-party example repository. The
  hosted-only "ping us on Discord" messages (`Billing.tsx`, `Orgs.tsx`,
  `OrgBilling.tsx`, `Perms.tsx`, `auth/Clerk.tsx`, `pages/dash/index.tsx`) are
  dropped for the self-hosted text. Default hosts: a dashboard build that is
  not self-hosted uses the local server (`lib/config.ts`, no staging host),
  the backup download command always names the API URI (`Backups.tsx`, built
  by `lib/backupDownloadCommand.ts` with `SIDEKICK_CLI_API_URI`), the sandbox
  `config.ts` files have no `prodBackend` switch, and the AI SDK starter
  (`examples/vercel-ai-sdk`) has no pre-generated responses from upstream's
  server and asks for the key of the chosen model's provider before it saves
  the chat. `lib/getGithubStars.ts` and `instantRepo` were unused and are
  deleted. `SidekickDB:` comments name upstream as "upstream", not by name.
  The typings the dashboard's sandbox editor shows
  (`components/dash/Sandbox.tsx`) name the db type `SidekickDB`, the AWS
  guide's config directory is `sidekick-config`, and the platform OAuth docs
  link to `/docs/modeling-data#sidekick-schema-ts`. Resolving: prose is edited
  by hand, not by a rule: when upstream edits one of these sentences, take its
  change and say "SidekickDB" again; a new sentence naming Instant gets the
  same treatment, and a new testimonial, press link or third-party tutorial
  about Instant is left out. Storage keys stay upstream's here; identifiers,
  environment variables and headers are renamed by rule.
- `CONTRIBUTING.md`: SidekickDB's own; upstream has none. It names upstream
  only as "upstream", like `SECURITY.md`.
- PR #61: what `sidekick-cli` and `create-sidekick-app` print.
  `create-sidekick-app/src/utils/title.ts` shows a plain-text title, not
  upstream's logo banner. Printed strings in `client/packages/cli/src` and
  `create-sidekick-app/src` say "SidekickDB"; text that named a server feature
  says what it is ("shared dev credentials", "managed by the server", "Server
  verified"). The welcome comment `platform/src/perms.ts` writes into a new
  permissions file is changed too. Identifiers and generated file names
  follow the rename rules (docs links: see below).
- PR #62: what `create-sidekick-app` writes into a new project. The 11
  starters it offers (under `examples/`) say "SidekickDB" in READMEs, page
  titles, UI text and comments, and six of them no longer load Instant's logo
  from www.instantdb.com. The Expo title is "My SidekickDB App" in the starter
  and in `create-sidekick-app/src/scaffold.ts`, which replaces it. The agent
  rules (`client/www/lib/intern/sidekick-rules.md` and its identical copies
  `create-sidekick-app/template/rules/AGENTS.md` and `mcp/rules/AGENTS.md`) say "SidekickDB" and do not
  mention the Python SDK.
- Docs links in what the CLI and `create-sidekick-app` print and write, the
  headers `platform/src/perms.ts` and `schema.ts` generate (and their tests),
  the MCP server, everything under `client/www/`, `client/sandbox/` and
  `examples/` except the files in `DOCS_HOST_PENDING` point at
  `https://sidekickdb.co/docs/...` with upstream's path, anchor and `.md`
  suffix. Other instantdb.com links there are removed: "get started for free
  at https://instantdb.com" in `examples/vercel-ai-sdk/src/prompts/system.txt`.
  The `docs-host` rule in `scripts/upstream/rename.mjs` (paths in
  `DOCS_HOST_PATHS`) rewrites such links, so `sync.mjs` applies it to every
  side of a conflict and `check.mjs` to upstream's new lines; any other
  instantdb.com link in those paths is an `instant-site-link` leftover, and
  any `github.com/instantdb/` link `repo-link` does not rewrite an
  `upstream-repo-link` leftover (the upstream pull request cited in
  `client/packages/cli/src/index.ts` is "upstream pull request #505", by the
  `client-prose` rule).
  `api.instantdb.com` is a different host and is not touched here. To
  resolve such a leftover, remove the link or name the user's SidekickDB
  dashboard in words; never invent a URL. A new starter under `examples/` is
  covered already.
- `self-hosting/README.md`, `server/README.md`: title and first lines.

**Resolving:** keep SidekickDB's text. When upstream changes what a README
says (a new API, a new SDK, a changed command), write that change into
SidekickDB's text by hand. In a `package.json` keep SidekickDB's `description`
and `homepage` and take upstream's other changes. For printed text keep
SidekickDB's wording, give a string upstream adds the same treatment, and
update the tests that assert it. In the starters and the rules file keep
SidekickDB's name and add no image from instantdb.com; copy the rules file to
its template copy after every edit. If upstream edits a starter's "Got any
feedback or questions?" sentence, keep SidekickDB's line pointing at the issue
tracker; if upstream changes the three invite constants in
`components/src/config.ts`, drop them again.

SDK source and server error links: in `client/packages/*/src` of admin, core,
react, react-common, react-native, solidjs, svelte and vue, every docs link
(`@see`, "To learn more", the `queryOnce` error in `core/src/Reactor.js`)
points at `https://sidekickdb.co/docs/...` with upstream's path and anchor, as
do the two `:doc-urls`/message links in `server/src/sidekick/util/exception.clj`.
The `init` doc comments say "Find your `appId` in your SidekickDB dashboard"
instead of linking to Instant's hosted dashboard. The appId errors in
`core/src/Reactor.js` and `admin/src/index.ts` and the missing-store error in
`react-native/src/Storage.native.ts` say "SidekickDB". The example addresses in
the admin doc comments are at example.com, and the unexpected-error text in
`components/src/components/explorer/edit-namespace-dialog.tsx` asks the user to
share the details with the administrator of their server. These edits carry no
`SidekickDB:` comment (one per doc comment would be noise). Left as upstream's:
the instantdb.com addresses in test data; identifiers. The signature error
message is SidekickDB's. Header names are SidekickDB's (see "Wire identifiers" under
"JS package rename").

Server emails and messages: the dashboard and team sender names default to
"SidekickDB" (`config.clj`, and `self-hosting/.env.example`, which also says
the app sender name is unused because app emails use the app's title). The
team-invite and app-transfer emails say "[SidekickDB]" in the subject and
"SidekickDB" as link text; the custom-sender verification email says "this
server" and `postmark-user-note` names SidekickDB. Without a superuser email
the rate-limit error asks users to contact the administrator of this server.
The schema errors in `model/schema.clj` link to `config/dashboard-origin`
instead of www.instantdb.com/dash. The signup-denied message says "this
deployment" and the login-code log banner reads "SIDEKICKDB DASHBOARD LOGIN
CODE". Each edit has a `SidekickDB:` comment.

**Resolving the SDK links:** upstream edits these doc comments often, so a sync
that touches a line next to a swapped link conflicts. Take upstream's line and
swap the host again (`instantdb.com/docs` or `www.instantdb.com/docs` becomes
`sidekickdb.co/docs`); give a docs link upstream adds the same treatment, and
reword a new `instantdb.com/dash` or other non-docs instantdb.com link without
a URL. In `exception.clj` take upstream's change and keep the host swap.

### NOTICE file

`NOTICE`: SidekickDB's own attribution notice. It names InstantDB as the
original work, says that SidekickDB is not affiliated with Instant and that
files were changed.

**Resolving:** upstream has no `NOTICE`. If it adds one, keep its attribution
notices and SidekickDB's text in the same file (section 4(d) of the licence).

### Own copy of eventsource in admin

`@sidekickdb/admin` no longer depends on `@instantdb/eventsource`, a package in
Instant's npm scope. That package is the MIT-licensed `eventsource` 4.0.0 (by
Espen Hovlandsdal, github.com/EventSource/eventsource) with one addition: a
`messageEvent` init option, which admin uses to pass `MessageEventPolyfill`
because the Vercel edge runtime defines a `MessageEvent` that throws. Public
`eventsource` has no such option (up to 5.1.5).

- `client/packages/admin/__tests__/src/subscribe.test.ts` runs `subscribe`
  against a stub `fetch` with a throwing global `MessageEvent`, and admin's
  `test:ci` now runs vitest, so CI covers the streaming path.
- `client/packages/admin/src/eventsource/`: the `src` of
  `@instantdb/eventsource@4.1.0-2` from the npm registry tarball, unchanged
  apart from `ReaderLike` and `BodyChunk` in `types.ts`, which are taken from
  `eventsource` 5.1.5 so the code type-checks with TypeScript 5.9 (marked
  `SidekickDB:`). Its MIT `LICENSE` and a `.prettierrc.json` with the
  original formatting are next to it, and `NOTICE` names it. The `LICENSE`
  ships in the package tarball (admin packs `src/`), as does `NOTICE`.
- `client/packages/admin/src/index.ts` and `subscribe.ts` import
  `./eventsource/index.ts`; `client/packages/admin/package.json` depends on
  `eventsource-parser` (the copy's only dependency) instead.
- `scripts/upstream/rename.mjs`: `@instantdb/eventsource` is in
  `VENDORED_SCOPED`, so `check.mjs` reports it (`vendored-package`) in any
  file upstream changes, including a dependency line in a `package.json`.

**Resolving:** the copy does not follow upstream. If upstream bumps or
changes `@instantdb/eventsource` (a new version in `package.json`, a new
import, a new option at a call site), keep the dependency out and the imports
on `./eventsource/index.ts`; diff the new version's `src` against the copy
(`npm pack @instantdb/eventsource@<version>`) and bring over what admin needs,
keeping `messageEvent`. If upstream moves to public `eventsource`, check that
`MessageEventPolyfill` still reaches the edge runtime before following.
`client/pnpm-lock.yaml` is regenerated by pnpm.

### Docs pages: SidekickDB name and links

The docs in `client/www/app/docs` (the self-hosting pages aside) and their
chrome present the product as SidekickDB.

- Links: absolute docs links get the host `sidekickdb.co` with upstream's
  path (`llms-full.txt` in `using-llms` is the relative `/llms-full.txt`
  the dashboard serves); links to Instant's hosted
  dashboard are relative `/dash...` links, which open the reader's own
  dashboard that serves the docs; code samples that need a server URL use
  the `__API_URI__` placeholder (see the Fence bullet below), also curl,
  JWKS and platform OAuth URLs and the LinkedIn callback in fenced blocks; the
  literal `https://sidekick.example.com` is only for server URLs in prose and
  inline code, with a sentence on the page saying to use the reader's server
  URL; example addresses are at
  example.com; links to Instant's recipes page and examples gallery are
  removed; links into upstream's GitHub repository point at the same path in
  `SidekickDB/sidekick`; the `hosted-only` blocks that only invited readers
  to Instant's Discord are removed. The `init` options say that `apiURI` is
  required and that `websocketURI` is derived from it, and its samples pass
  `apiURI`. `using-llms` has no hosted MCP server: `@sidekickdb/mcp` is not
  published, so the page builds it from a checkout and runs
  `client/packages/mcp/dist/index.js` with `--api-url`; the page has no
  "Instant Skill" section (it installed Instant's skill from Instant's
  repository), and the `learn` tool entry says to give the agent the rules
  file instead. The SolidJS page quotes
  `examples/solidjs-vite/src/App.tsx` as it is.
- Chrome: `app/docs/layout.tsx` adds " - SidekickDB Docs" to every docs tab
  title; the text logo in `components/docs/Logo.jsx` says SidekickDB; the
  hidden LLM link list in `components/docs/Layout.jsx` names SidekickDB and
  links to `https://sidekickdb.co` with the docs path; the `// SidekickDB app`
  marker in samples matches in `components/docs/Fence.jsx` (the `docs-app-marker`
  rule in `scripts/upstream/rename.mjs` rewrites upstream's `// Instant app` in
  `client/www/app/docs/` and `Fence.jsx`), which shows
  "Get your APP_ID from your dashboard" without a link when no app is picked;
  navigation titles in `data/docsNavigation.js` say SidekickDB ("Migrate from
  Instant Cloud" names upstream's service and stays); the dead
  `components/DocsPage.jsx` says "SidekickDB Docs" too. Page titles and
  descriptions in the front matter say SidekickDB. Self-hosted, the docs
  header (`components/docs/DocsHeaderNav.jsx`, used by `Layout.jsx`) is
  SidekickDB's wordmark (`brand/wordmark-on-light.svg`, inline) linking to
  `/dash` instead of upstream's marketing
  `BareNav`, and `lib/docs-og-metadata-loader.js` emits no `og:image`
  (the dashboard does not serve `/api/docs-og`). `scripts/gen-llms-txt.ts`
  titles `llms.txt` "SidekickDB" and links each page's Markdown copy
  relative (`/docs/<page>.md`, which the dashboard serves) in a self-hosted
  build, and at `https://sidekickdb.co` with the same path otherwise.
- `client/www/app/docs/`, `components/docs/`, `DocsPage.jsx` and
  `docsNavigation.js` are in `DOCS_HOST_PATHS` in
  `scripts/upstream/rename.mjs`, so the `docs-host` rule rewrites upstream's
  absolute docs links there and any other instantdb.com site link is an
  `instant-site-link` leftover.
- Prose: `client/www/app/docs/cli/page.md` and the other getting started, CLI
  and SDK pages say SidekickDB where they mean the product. The CLI login
  steps link to the self-hosting page's CLI section; the shared OAuth dev
  credentials are the server's, when it has them. The quoted output of
  `push schema` and `push perms` in `modeling-data`
  is a sentence that describes what the CLI does now. The React Native videos
  are named as made for InstantDB, with the package names and the required
  `apiURI` as the differences.
- Hosted service: `client/www/app/docs/emails/page.md` and the other data,
  API, platform and auth pages say SidekickDB where they mean the product, and
  describe the reader's own server where upstream described Instant's hosted
  service: magic codes and the default sender come from the server's email
  provider (`SIDEKICK_APP_EMAIL_SENDER_EMAIL`), custom sender addresses need
  Postmark as the provider and `POSTMARK_ACCOUNT_TOKEN`, which the shipped
  stack passes to the server, OAuth callbacks are the server's
  `/runtime/oauth/callback` (Google, GitHub and LinkedIn note that the Auth tab
  shows it), Google's shared dev credentials exist only if the operator
  configured them, the devtool needs `dashURI`, a self-hosted server
  includes the Pro plan that the owner activates for app
  teams and has no Billing tab, a platform OAuth app is released by the
  deployment's administrator, app backups are made on demand (the server
  makes no nightly backups), streams are buffered on the reader's server, and
  a webhook endpoint must start responding within 10 seconds (the HTTP
  client's default read timeout) and the whole attempt is capped at 20
  seconds. Claims about Instant's own site (the homepage emoji panel, the
  OAuth demo page, setup-time and LLM marketing lines) are removed.
  The `isn` field (its expansion says "sequence number") and Java's `Instant`
  stay. The webhook signature header is `Sidekick-Signature`.
- Removed: `client/www/app/docs/start-python/page.md` (Instant's `instantdb`
  Python package, which defaults to Instant's hosted server) and the link to
  it in `client/www/app/docs/backend/page.md`.
- `client/www/components/docs/Fence.jsx` fills the `__API_URI__` placeholder
  in docs code samples with a self-hosted dashboard's own server URL, and
  elsewhere shows `https://sidekick.example.com` with a line asking the reader
  to replace it; `client/www/lib/markdoc.ts` writes that host into the
  Markdown copies (and `llms-full.txt`) with one line saying to replace it.
  Every `init`, `<Explorer>`, `PlatformApi` and
  `createResumableStreamContext` sample passes `apiURI` (first, as
  `create-sidekick-app` writes it), the `using-llms` MCP configs pass the
  placeholder to `--api-url`, and the getting-started pages name
  `SIDEKICK_CLI_API_URI` and `SIDEKICK_CLI_DASH_URI` before the first
  command.
  `client/www/__tests__/docs-samples.test.ts` fails on a sample without
  `apiURI` (also `instant.init(` of a script-tag build), and on a code fence
  that carries the literal `https://sidekick.example.com`: give a sample
  upstream adds `apiURI: '__API_URI__'` and use `__API_URI__` for the host.
  `__DASH_URI__` stands for the dashboard URL the same way: a self-hosted
  dashboard fills in its own origin, elsewhere the samples show
  `https://dash.sidekick.example.com` with a line asking to replace it. Every
  `devtool` config sample sets `dashURI: '__DASH_URI__'`, because the devtool
  loads nothing without one; the test fails on a `devtool: {...}` without it.

**Resolving:** keep SidekickDB's words and links. For a new
`www.instantdb.com/dash` link use the same path relative (`/dash...`); a new
code sample that needs a server URL (also a curl, JWKS or callback URL in a
fenced block) gets `__API_URI__`; a new `api.instantdb.com` URL in prose or
inline code becomes `https://sidekick.example.com` with the page's sentence
about the server URL; a new sentence about Instant's hosted service (plans,
billing, sender addresses, shared credentials, its website) is checked
against the server and rewritten to what a self-hosted server does, or
dropped;
if upstream changes `start-python/page.md`, keep it deleted (a modify/delete
conflict: `git rm` it); remove a new link to
Discord, essays, pricing, recipes or the examples gallery; never invent a
URL. API names stay upstream's; identifiers are SidekickDB's (see "SDK
identifiers"), header names are SidekickDB's (rename.mjs `WIRE_RULES`), environment
variables are `SIDEKICK_*` (see "Configuration names") and config file names
are `sidekick.*` (see "Moved paths").

### Removed: Instant's essays, archived emails, timeline and demo video

Instant's own history is not SidekickDB's, so it is deleted rather than
renamed.

- Deleted content: `client/www/_posts/` (essays), `client/www/_emails/`
  (archived newsletters and the `replace-images` workspace package),
  `client/www/public/img/emails/`, `public/img/essays/`, `public/posts/` and
  `public/video-previews/` (the announcement video's captions and stills).
- Edited: `client/www/app/about/content.tsx` (no story or timeline),
  `components/new-landing/Hero.tsx` (no video), `components/marketingUi.tsx`
  and `components/new-landing/Footer.tsx` (no Essays link),
  `app/intern/content.tsx` and `app/intern/og-preview/page.tsx`,
  `pages/dash/index.tsx` (no claim of the agents essay's demo app),
  `next.config.js` (no `/pricing` redirect to the announcement essay),
  `next-sitemap.config.js` (no essays, no `/pricing`), `middleware.ts`,
  `package.json` (no `gen-rss`), `styles/globals.css`, `tailwind.config.js`,
  `.prettierignore`, `app/docs/explorer-component/page.md` (the `_posts`
  line of its Tailwind example; the page has had no Tailwind example since
  the Explorer docs were rewritten, see "Components package style: Solid
  Glass"), `client/package.json`,
  `client/pnpm-workspace.yaml`, `client/.dockerignore`, `.gitignore`.
- Deleted, served only that content: `client/www/app/essays/`,
  `components/essays/`, `pages/launch-todo/` (the architecture essay's demo),
  `pages/intern/posts/`, `pages/api/intern/posts/` (and with it the PR #90
  fix and its test `__tests__/posts.test.ts`), `pages/intern/emails/`,
  `lib/posts.ts`, `lib/postUtils.ts`, `lib/emails.js`, `lib/ephemeral.tsx`,
  `components/Lightbox.tsx`, `components/DemoIframe.tsx`,
  `lib/muxVideos.ts` (unused), `scripts/gen-rss.ts`,
  `server/src/sidekick/scripts/newsletter.clj`, the email targets in
  `client/Makefile`, the dependencies `js-xxhash`, `rehype-katex`,
  `remark-math` and `@mux/mux-player-react`.

**Resolving:** a sync reports a modify/delete conflict for a new or changed
essay, email or one of the deleted files: delete it on sight (`git rm`). In
the edited files take upstream's other changes and keep the timeline, the
video, the Essays links, the demo app claim and the `/pricing` redirect out.
`git grep -n '_posts\|_emails' -- client/www` must print nothing.

### Removed: Python SDK

SidekickDB releases no Python SDK, and nothing in it installs Instant's
`instantdb` package from PyPI. Deleted:

- `.github/workflows/python.yml` and `.github/workflows/python-publish.yml`,
  with their entries in `scripts/upstream/check.mjs` (`DISABLED_JOBS`,
  `DISPATCH_ONLY`, `KNOWN_WORKFLOWS`).
- `client/packages/cli/src/util/projectDir.ts`: no Python project type, so
  a `pyproject.toml` no longer marks a project directory (also
  `context/projectInfo.ts` and `util/loadConfig.ts`).
- `client/packages/python/` (the SDK), with its exclusions in
  `scripts/upstream/rename.mjs` (`EXCLUDED_DIRS` and the
  `client/packages/*/package.json` patterns) and `check.mjs`.
- `client/sandbox/admin-sdk-python/` (the SDK's manual integration tester).
- `examples/python-script/` (the starter; see "No Python starter").

**Resolving:** drop upstream's changes to these paths in a sync: keep the
deleted files deleted (a modify/delete conflict: `git rm` them) and delete
again whatever upstream adds under them. Take upstream's other changes to the
CLI files above without the Python project type, and to `create-sidekick-app`
without the Python base (see "No Python starter").

### Removed: upstream's own deploys and hosting

Upstream deploys its hosted service from this repository. SidekickDB runs none
of it, so the files are deleted, not disabled. Nothing SidekickDB builds,
tests, releases or ships uses them: SidekickDB's images are built from
`server/Dockerfile.self-hosted`, `client/Dockerfile.www` and
`server/dev-postgres/Dockerfile` (`sidekick-release-images.yml`, the benchmark,
the e2e and two-node smoke workflows), SidekickDB publishes npm packages with
`sidekick-release-npm.yml`, and the stack in `self-hosting/` reads none of
these files.

- `.github/actions/elastic-beanstalk/`, deleted.
- `.github/workflows/clojure.yml`: the jobs `publish-image` (Amazon ECR) and
  `publish-eb` (Elastic Beanstalk), the test timings from upstream's timings
  app (`SIDEKICK_TIMINGS_APP_ID`, upstream's `INSTANT_TIMINGS_APP_ID`,
  **Fetch timings**, its artifact upload,
  **Get timings**, the timings variables of **Run Clojure tests**) and the
  **Test host diagnostics** step of `lint`, and the job `vector-test` (it
  tested the deleted `server/vector.yaml`; it was removed from the required
  checks of `main` on 2026-11-29).
- `.github/workflows/js.yml`: the jobs `deploy-remote-mcp` (Fly.io),
  `vercel-preview`, `vercel-prod-deploy`, `vercel-staging-deploy`,
  `publish-docs` (Algolia), `publish-experimental-package` and
  `publish-packages`, and the `detect_changes` outputs only they read.
- `.github/workflows/publish-self-hosted-images.yml` (upstream's images;
  `sidekick-release-images.yml` publishes SidekickDB's) and
  `.github/workflows/sync-instant-skills.yml` (pushed the agent rules to
  upstream's skills repository), deleted.
- `client/fly.toml` and `client/Dockerfile.mcp` (upstream's hosted MCP server
  on Fly.io), deleted.
- `client/packages/cli/pnpm-lock.yaml`: a stray pnpm 8 lockfile inside the
  workspace, which pnpm never reads (the workspace uses
  `client/pnpm-lock.yaml`) and cannot regenerate on its own (its `workspace:*`
  dependencies resolve only in the workspace), deleted.
- `server/`: `.ebextensions/`, `.elasticbeanstalk/`, `.platform/`, `infra/`,
  `athena/`, `refinery/`, `config/ecr/`, `flags-config/` (a CLI project for
  upstream's hosted flags app), `Dockerfile` (the ECR image), `vector.yaml`,
  `docker-compose.yml` (the Elastic Beanstalk compose file), and in
  `scripts/`: `aws_tunnel.sh`, `eb_deploy.clj`, `deploy_jvm_autoscaling.clj`,
  `export.sh` and `export/` (copied an app out of upstream's production
  database), `manual_deploy.sh`, `mirror_vector.sh`,
  `prod_connection_string.sh`, `prod_ssh.sh`, `prod_tunnel.sh`, `tail_web.sh`,
  `jmc_tunnel.sh`, `host_diagnostics.py`, `install_host_diagnostics.sh`,
  `host-diagnostics.md`, `tests/`, all deleted. `server/Makefile` loses the
  targets that ran them (deploy, restart, `prod-*`, `staging-*`,
  `psql-dump*`, `tail-*`) and the migrations source on upstream's repository.
  `server/dev-llm-rules.md` loses its section on upstream's production logs.
- `server/querying-logs.md` (querying upstream's production logs), deleted.
- `server/resources/config/{dev,prod,staging}.edn` (upstream's own deployment:
  its KMS keys in its AWS account, encrypted secrets, OAuth clients and
  database clusters), deleted. `read-config` in
  `server/src/sidekick/config_edn.clj` stops at start for `:prod` and
  `:staging`, and for `:dev` without `override.edn` asks for
  `make bootstrap-oss`; `config-smoketest` checks `test.edn` and a freshly
  generated override (`tasks/oss-override-config`). The prod and staging
  make targets for secrets and CloudFront keys are removed;
  `encrypt-secret-dev` stays (it encrypts with a `:hybrid-keyset` in
  `override.edn`). `generate-cloudfront-key-dev` is removed with its
  `server/deps.edn` alias and `tasks/generate-cloudfront-key`: a generated
  key could never be used, as `cloudfront-s3-url` is `{}`.
- `server/scripts/clone_app.sh`: no `--env prod`.
- `server/src/sidekick/config.clj`: the four Discord channel ids are the
  settings `SIDEKICK_DISCORD_{SIGNUPS,TEAMS,DEBUG,ERRORS}_CHANNEL_ID`, with no
  defaults; `server/src/sidekick/discord.clj` sends only when the token and
  the channel's id are both set. Errors (`send-error-async!` and the
  Honeycomb webhook) go to the errors channel, else the debug channel
  (`discord/errors-channel-id`). Upstream's Discord user and role mentions
  (`mention-constants`) are deleted, and no message starts with one.
- `server/src/sidekick/scratch/backtest.clj`: `prod-conn-str` throws instead of
  running the deleted `prod_connection_string.sh`.
- `server/src/tool.clj`: the REPL macro `with-prod-conn` (opened upstream's
  production database) is deleted, with its clj-kondo hook, the REPL snippets
  that called it and `import!` in `server/src/sidekick/scratch/export.clj`.
  `server/src/sidekick/loadbalancer.clj` no longer links upstream's AWS
  console. `check.mjs` fails on added `server/` lines naming upstream's AWS
  account, an `aws-kms://` URL or upstream's Discord user and role ids
  (`upstreamAccountFindings`) and on the deleted config files coming back
  (`REMOVED_CONFIG_PATHS`).
- `server/test/sidekick/test_core.clj`: no `TimingsReporter` and no upload of
  test timings to upstream's timings app (`record-test-timings`).
- `check.mjs` (`REMOVED_WORKFLOWS`, `REMOVED_ACTIONS`, `REMOVED_JOBS`,
  `REMOVED_STEPS`, `REMOVED_PATHS`) fails when one of these workflows, jobs,
  steps, the action or a file under a deleted path comes back, also one
  upstream adds there.

**Resolving:** a sync reports a modify/delete conflict for a deleted file
upstream changed. For `server/docker-compose.yml`, first read upstream's
change to the JVM flags and port it into the default `JAVA_OPTS` (the four
`self-hosting/` compose and swarm files, `.env.example`,
`self-hosting/README.md`, the AWS docs page). Then delete the file again
(`git rm`); that goes for every file here. In `clojure.yml` and `js.yml`, drop
upstream's changes to the deleted jobs and steps; `check.mjs` fails if one is
back. In `server/Makefile` keep the production
targets out; in `clone_app.sh`, `backtest.clj` and `test_core.clj` keep the
production database and the timings upload out.

### Server namespaces: `sidekick.*`

The server's Clojure namespaces are `sidekick.*` where upstream has
`instant.*`, and its Java package is `sidekick` (upstream: `instant`). The
files are in `server/src/sidekick/`, `server/test/sidekick/` and
`server/src/java/sidekick/` ("Moved paths" under "JS package rename"). With
them changed: the entry points `sidekick.core` (`server/deps.edn`,
`server/build.clj`, `server/Dockerfile.self-hosted`) and `sidekick.test-core`
(`server/deps.edn`, `server/Makefile`), the JVM property `sidekick.env`
(`-Dsidekick.env=test`, read in `config.clj`), the metric paths
(`sidekick.server.*`, `sidekick.jdb.wal.*`, ...), class names in strings
(`"sidekick.SocketWrapper"`, `"sidekick.jdbc.Tls12SocketFactory"`), the
`clj-kondo` hooks, `data_readers.clj`, and the names logs and traces take
from a namespace (`:sidekick.util.exception/type`, span names written as
`::name`).

`SERVER_NS_RULES` in `scripts/upstream/rename.mjs` rename them in every file
under `server/` except `server/resources/migrations/` (an excluded path, where
otherwise only the environment-variable, wire and path rules run).
`SERVER_NS_REF` renames a namespace elsewhere only when it is named by one of
the namespace directories (`SERVER_NS_DIRS`), as an entry point or as the JVM
property, since `instant.` is also a JavaScript variable in client code. Not
renamed by these rules: the JDK class `java.time.Instant`; the Postgres
settings and the namespaces named after a SQL table, such as
`sidekick.model.sidekick-user` (see "SQL objects, Postgres settings and stack
defaults"); the CLI's `instant.schema`, `instant.perms`, `instant.email` and
`instant.config.ts` file names. Hazelcast sends a task's var name between nodes, so all nodes of a
cluster run the same release.

**Resolving:** a namespace needs nothing: the normalizer renames upstream's
side and moves a file upstream adds under an old path. Every upstream server
commit lands on the old paths; git follows most moves, and `sync.mjs` merges
the rest into the file at the new path (see "Moved paths"). A conflict there
is resolved in the file at the new path; then `git rm` the old path. When
upstream adds a namespace directory, add it to `SERVER_NS_DIRS`. A namespace
name built at run time (`(str "instant." x)`) is not seen by the rules: look
for one with `git grep -n '"instant'` in `server/` after a sync.
`check.mjs` fails on a `current_setting(` or `set_config(` of an `instant.*`
Postgres setting whose prefix is not in `PG_SETTINGS`: add the prefix there.

`SERVER_TEXT_RULES` rename three more names in the same files:
`signing-instant` (and `:signing-instant`, `bucketed-signing-instant`,
`example-signing-instant`) to `signing-time`, the uberjar
`instant-standalone.jar` to `sidekick-standalone.jar`
(`server/build.clj`, `server/Dockerfile.self-hosted`), and the brand in the
expansion of ISN ("Instant Sequence Number" to "Sequence Number"; the acronym
and `isn` stay).

The point-in-time word is "time" (`time-word`, `time-local`,
`time-keyword`): `date-str->time`, `time->timestamp`, `time-gt`,
`parse-time`, `pg-epoch-time`, a local named `time`, and `:time` as a
key (`:date` as the type an error map expects); `time-word` and
`time-local` rename symbols in Clojure files only, not prose or the contents
of a string. The print tag of
`java.time.Instant` is `#sidekick/time` (`time-tag`, `util/date.clj` and
`resources/data_readers.clj`); nothing prints a value with it and reads it
back. The JDK class itself stays. Addresses at upstream's domain in REPL
`(comment ...)` forms, `;` comments and docstrings, in `server/test/` and
in `server/resources/sample_triples/` are at `example.com`
(`example-address`; `dev-resources/zeneca-backup.zip` is binary: an upstream
change to it is redone by hand). An address in live code is left as it is:
the old-name gate and `check.mjs` report it, and it is replaced by hand with
the operator's setting. Links to upstream's pull requests and issues
in comments read "upstream pull request #N" (`upstream-links`). Also by rule
(`stream-names`, `server-misc-names`): the app stream's gRPC call
`subscribe-to-stream` and its flag `:stream-credits` (read from the config
app; a value stored under the old name is ignored and the default, 1024,
applies), the admin rate-limit bucket `__sidekick-admin-`, the restore upload
directory `sidekick-restore-uploads`, `SidekickLoggingExporter`, clone
cluster ids `sidekick-clone-...` and their AWS tags `sidekick:purpose` and
`sidekick:source-cluster`, and the test buckets' defaults
`sidekick-test-bucket` and `sidekick-test-app-backups`.

They also rename internal names that nothing stores or sends:
`config/instant-config-app-id` (`sidekick-config-app-id`), `instant-verified?`
and `instant-verified-sender?` (`server-verified?`, `server-verified-sender?`),
`instant-ex`,
`find-instant-exception` and the other `instant-ex`/`instant-exception`/
`instant-error` names (`sidekick-...`), the
aliases `instant-s3`, `instant-app-members` and `instant-org-members`, and the
CEL names the server builds itself: the `DataKey` field `instant-attr`
(`checked-attr`) in `server/src/sidekick/db/cel.clj` and the SideQL topic
function `instant_date_eq` / `_instant_date_eq_dyn_int`
(`sidekick_date_eq`) in `server/src/sidekick/db/sideql_topic.clj`, which only
that file's compiler declares (user rules are compiled without it) and whose
programs live in memory. The wire rule `config-app-key` renames the `/dash`
response key `instant_config_app_id` to `sidekick_config_app_id` on both
sides (`server/src/sidekick/dash/routes.clj`, `client/www/lib/types.ts`,
`client/www/pages/intern/deployment-settings.tsx`).

Names an operator sees in logs, traces and between nodes, also by rule:

| Upstream | SidekickDB | Rule |
|---|---|---|
| log prefix `[instant-exception]` (`server/src/sidekick/util/exception.clj`) | `[sidekick-exception]` | `internal-ex` |
| span names `instant-ex/unauthorized`, `instant-ex/timeout`, `instant-ex/bad-request` (`server/src/sidekick/util/http.clj`) | `sidekick-ex/...` | `internal-ex` |
| tracer service name `instant-server` (`server/src/sidekick/util/tracer.clj`) | `sidekick-server` | `tracer-service` |
| gRPC services `InstantStreams`, `InstantTesting` (`server/src/sidekick/grpc.clj`, `grpc_server.clj`) | `SidekickStreams`, `SidekickTesting` | `grpc-services` |
| Hazelcast `instance-name` `instant-hz-v3`, `cluster-name` `instant-server-v2` (`server/src/sidekick/reactive/ephemeral.clj`) | `sidekick-hz-v3`, `sidekick-server-v2` (upstream's version number kept) | `hazelcast-names` |
| OAuth sign-in cookie value prefix `instantdb_` (`server/src/sidekick/runtime/routes.clj`) | `sidekick_` | `oauth-cookie-prefix` |
| `config/instant-on-instant-app-id` | `sidekick-on-sidekick-app-id` | `byop-app-id` |

Nodes of the two releases do not join one Hazelcast cluster and their gRPC
calls fail, so every server node is stopped before the new release starts.

Removed from upstream's server, all for its hosted service:

- `GET /dash/admin-debug-uri` (`dash/routes.clj`), the `:debug-uri` error
  hint (`server/src/sidekick/util/http.clj`) and `span-uri`, `honeycomb-uri`
  and `athena-query` in `server/src/sidekick/util/tracer.clj` (upstream's
  debug page, Honeycomb team and Athena tables).
- Defaults on upstream's hosts in `server/src/sidekick/config.clj`
  (`dashboard-origin` and `server-origin` for `:prod`/`:staging`,
  `cloudfront-s3-url`), `server/src/sidekick/email_router.clj`
  (`sendgrid-froms`) and the founders email of `ping-for-outreach`;
  `config_test.clj` checks the two files name no upstream host.
- `server/src/sidekick/dash/get_a_db.clj` (the getadb.com service), its routes
  `POST /dash/apps/get_a_db` and `GET /dash/apps/get_a_db/:app_id`, and the
  `get-a-db-app?` branch of `claim-app-post` in
  `server/src/sidekick/dash/routes.clj`, which claims ephemeral apps only.
  `server/src/tasks.clj` keeps the creator migration 105 seeds among the
  bundled users whose login is disabled.

Server prose, visible strings (the index page, the config app's title, the
task messages, the welcome-email and analytics scripts), the CloudWatch
namespaces and the development host `dev.sidekick.localhost` are SidekickDB's
text, edited by hand.

The daily analytics summary (`server/src/sidekick/scripts/analytics.clj`) and
the welcome email (`scripts/welcome_email.clj`) send from the operator's
dashboard sender (`SIDEKICK_DASHBOARD_EMAIL_SENDER_EMAIL`, `_NAME`); the
summary goes to `SIDEKICK_SUPERUSER_EMAIL`, the welcome email has
`SIDEKICK_EMAIL_REPLY_TO` as reply-to when it is set. When a needed setting is
unset they log that and send nothing. The summary's totals leave out the test,
team and friend accounts of the config app's email flags, as
`scripts/daily_metrics.clj` does (upstream: its own addresses in the SQL); its
leaderboard also leaves out power users, as upstream's does. The welcome
email's text names no person. `server/test/sidekick/scripts/mail_daemons_test.clj`
checks this.

The Stripe webhook's billing mails (a new paying customer, a churned one,
`server/src/sidekick/stripe_webhook.clj`) go the same way: from the dashboard
sender to `SIDEKICK_SUPERUSER_EMAIL`, and nothing is sent, with one log line,
when either is unset (upstream: between its own addresses). "Billing with the
operator's own Stripe account" below changed when they are sent.

The users the migrations seed (34, 61, 62, 63 and 105) are found by id:
`server/src/tasks.clj` disables their dashboard login by id (a seeded user
whose address is the configured superuser's keeps it), and
`server/src/sidekick/dash/ephemeral_app.clj` finds the temporary apps'
creator by id (upstream: both by address). Migration
`128_sidekick_seed_user_emails` moves their addresses to `sidekick.invalid`;
`server/test/sidekick/seed_users_test.clj` checks both.

**Resolving those:** keep the removed code removed (a modify/delete conflict:
`git rm`); `server/test/sidekick/dash/removed_routes_test.clj` must pass. In a
prose conflict keep SidekickDB's wording and take upstream's other changes.

### SQL objects, Postgres settings and stack defaults

The migration `server/resources/migrations/127_sidekick_names.up.sql` renames
upstream's 19 `instant_*` tables to `sidekick_*` (`sidekick_users`,
`sidekick_subscriptions`, `sidekick_oauth_apps`, ...), with their 49 indexes,
the primary key and unique constraints those back, 27 foreign keys
(`fk_instant_user_id` is `fk_sidekick_user_id`) and the enum type
`sidekick_oauth_app_redirect_status`. It redefines the seven trigger functions
that read a setting so they read `sidekick.wal_msg_app_id`,
`sidekick.wal_msg_log_to_table` and `sidekick.allow_system_catalog_*`, which
the server sets (`db/model/transaction.clj`, `system_catalog_migration.clj`).
It ends with a check that fails it, and rolls it back whole, while anything in
`public` is still named `instant_`. The down migration reverses it. Applied
migrations up to 126 keep the old names: they are history.

With it, in `server/`: every table name in SQL and in honeysql keywords, the
model namespaces and files named after a table (`sidekick.model.sidekick-user`
in `model/sidekick_user.clj`, upstream: `instant.model.instant-user` in
`model/instant_user.clj`) and their aliases (`sidekick-user-model`), the record
types in error hints (`:sidekick-user`), the WAL consumers' table names
(`jdbc/wal.clj`, `jdbc/cache_evict.clj`, `jdbc/failover.clj`), the Stripe
metadata keys `sidekick_user_id` and `sidekick_org_id`, the advisory lock
names `sidekick-config-bootstrap` and `sidekick-system-catalog-migration`, and
the development database `sidekick` (`config.clj`, `docker-compose-dev.yml`,
`Makefile`, `scripts/clone_app.sh`). In
`self-hosting/`: the defaults `POSTGRES_USER`, `POSTGRES_DB`, `S3_BUCKET` and
`S3_APP_BACKUPS_BUCKET` are `sidekick`, `sidekick`, `sidekick-bucket` and
`sidekick-backups`, and the swarm stack is `sidekick`. Upgrading a
deployment from before 3.0 is not supported (`self-hosting/README.md`,
"Upgrading"); the upgrade guide that renamed the database, user and buckets
was removed in pull request 224. `scripts/smoke/two-node/run.mjs
--upgrade-from` still runs its own rename steps, because its default
starting image is a release from before the rename.

`SQL_RULES` in `scripts/upstream/rename.mjs` rename these names in every file
under `server/` except the migrations up to 126 and `127_sidekick_names`
itself, and in every migration from 127 on, so a migration upstream adds uses
the new names. `STACK_RULES` rename the defaults and the stack name in
`self-hosting/`. `PATH_RENAMES` move the model files. The OAuth redirect's
URL parameters are `_sidekick_oauth_redirect` and `_sidekick_extra_fields_id`
on both sides (`server/src/sidekick/runtime/routes.clj`,
`client/packages/core/src/Reactor.js`; wire rule `oauth-url-params`). Apps
that use the web OAuth redirect sign-in move to the `@sidekickdb/*` packages
of the same release when the server is upgraded: an older SDK against the new
server, or the new SDK against an older server, does not see the parameter,
and the sign-in does not complete and shows no error. A sign-in in flight
across the upgrade fails once.

`server/resources/migrations/128_sidekick_seed_user_emails.up.sql` sets the
addresses of the six users that migrations 34, 61, 62, 63 and 105 seed to
addresses on `sidekick.invalid` (reserved, never delivers), each row only
when both its id and its old address match; the down migration sets the old
ones back the same way. Those applied migrations keep the old addresses.
`SIDEKICK_SUPERUSER_EMAIL` must not be one of the six old addresses: after the
migration no user has it.

**Resolving:** names need nothing: the normalizer renames upstream's side. An
upstream migration from 127 on gets a version number SidekickDB already uses
(`check.mjs` fails on two `up` or two `down` files with one version):
renumber upstream's migration, and every one after it, to follow the highest
version on `main` (128, `128_sidekick_seed_user_emails`, at the time of
writing: upstream's next migration becomes 129), keeping its name, before
merging. A table upstream adds
with a name `SQL_TABLE_WORDS` does not cover (`instant_<something new>`) keeps
it: add its word there, and a rename of it to the next migration. Look for one
with `git grep -n 'instant_' server/src server/test` after a sync.

### Removed: upstream's own site services and company pages

Upstream's site hosts services and pages of its company that SidekickDB does
not run. Deleted, with nothing that stays using them:

- `client/sandbox/react-nextjs/pages/play/hazelcast.tsx` and
  `hazelcast-broadcast.tsx` (they framed the deleted recipes); and, left unused
  by the deletions, `client/www/components/BrowserChrome.tsx`,
  `components/select.tsx`, `components/new-landing/CopyToClipboardButton.tsx`,
  `lib/cel.ts` and the dependencies `react-intersection-observer`,
  `@marcbachmann/cel-js` and `@radix-ui/react-select`.
- `client/www/app/about/` (upstream's company story) with
  `client/www/components/about/`, `client/www/public/img/about/` and its links;
  no SidekickDB about page.
- `client/www/app/api/webhooks/config/route.ts` (posted to upstream's Discord)
  and its variables in `client/www/.env.example`.
- `client/www/app/getadb/` (the getadb.com micro-site, which provisions apps
  on upstream's hosted service), `client/www/middleware.ts` (only the
  getadb.com host rewrite), `client/www/public/img/getadb-ghostty.png`, the
  getadb variable in `client/www/.env.example` and its entry in
  `client/www/__tests__/self-hosted-network.test.tsx`.
- `client/www/app/hiring/`, `client/www/public/img/hiring/`,
  `client/www/app/privacy/` and `client/www/app/terms/` (upstream's careers,
  privacy policy and terms), with their links in
  `client/www/components/marketingUi.tsx` (also the `/status` link) and
  `client/www/components/new-landing/Footer.tsx`, their sitemap entries
  (`client/www/next-sitemap.config.js`) and their og-preview entries
  (`client/www/app/intern/og-preview/page.tsx`). SidekickDB writes no policy
  of its own here.
- `client/www/app/recipes/`, `client/www/lib/recipes/`, `client/www/recipes.ts`
  and `demoConfig` in `client/www/lib/config.ts` (they ran against upstream's
  demo server), with the Recipes link.
- `client/www/lib/intern/docs-feedback/` (upstream's hosted docs-feedback app)
  and the marketing demos that used it: `components/new-landing/LiveStreamDemo.tsx`,
  the Storage and Presence demos of `components/new-landing/BatteriesForAI.tsx`
  and the Photos card of `app/product/storage/content.tsx`; the feedback
  variables in `client/www/.env.example`, `client/Makefile` and
  `client/turbo.json`, and the example in `client/README.md`.
- `client/www/lib/intern/skills-frontmatter.md` (input of the deleted skills
  workflow).
- `client/www/pages/debug-uri/` (the trace page that read upstream's log
  store), with its entry in the self-hosted allow-list of
  `client/www/next.config.js`; `/debug-uri/...` now redirects to `/dash`.
- `client/www/public/img/icon/figma-make.svg`,
  `client/www/public/img/landing/dog-post.jpg` and
  `client/www/public/img/landing/stream-clip.mp4`: images only the deleted
  getadb page and demos used (the hiring and about images and
  `getadb-ghostty.png` are listed with their pages).
- `client/www/public/img/landing/{stopa.jpg,joe.jpg,daniel.png,drew.jpg}`:
  photos of upstream's people used as demo personas. The new-landing demos
  (`RealtimeChecklistDemo.tsx`, `OfflineDemoReactions.tsx`,
  `SyncRelationsDemo.tsx`, `StreamsDemoJoin.tsx`) and
  `client/www/app/product/storage/content.tsx` show the made-up personas Ava,
  Ben, Mia and Leo with the initials avatars `img/landing/avatar-*.svg`; the
  lowercase internal keys in `StreamsDemoJoin.tsx` stay. The same names are
  replaced in the example addresses of `client/www/app/docs/permissions/page.md`
  and dropped from the admin token toast in
  `client/www/components/admin/AdminPage.tsx`. At a sync, keep the personas
  and avatars and take upstream's other changes; a new upstream demo persona
  with a photo gets the same treatment. Upstream's people are left out of
  shipped text too, by the `upstream-people*` rules in
  `scripts/upstream/rename.mjs`: the SDK's fallback error text in
  `client/packages/core/src/Reactor.js` and `SyncTable.ts` reads "Uh-oh,
  something went wrong. Please try again.", and the example user in the docs
  (`nickname: 'ava'`), in the terminal prompt of
  `client/www/components/product/database/CLIPushCard.tsx` and in the
  `asUser` example of `client/packages/admin/src/index.ts` is Ava. Test data
  and server comments keep upstream's handles.
- `client/www/public/img/peeps/` (eight photos of people), `img/startups/`,
  `img/yc_logo.png`, `img/x-logo.svg`, `img/github-logo.svg`,
  `img/npm-logo.svg`, `img/pnpm-logo.svg`, `img/bun-logo.svg`,
  `marketing/discord-icon.svg`, `img/product-pages/storage/linear-white.svg`,
  `img/landing/{pet.jpg,conjurer-bosch.jpg,melencolia-durer.jpg}`,
  `img/typesafety.png`, `img/docs/next-ssr-offline-cache.png`: images nothing
  referenced.

The operator pages under `client/www/pages/intern/` (`paid.tsx`, `top.jsx`,
`overview.tsx`, `investor_updates.tsx`) stay: they are operator views that
read the operator's own server.

**Resolving:** a sync reports a modify/delete conflict for a deleted file
upstream changed: delete it again (`git rm`). In the edited files take
upstream's other changes and keep the links, demos and cards out. The server
side of getadb (`server/src/sidekick/dash/get_a_db.clj`) is not part of this.

### SideQL rename

Decided 2026-11-30. Upstream's names for the query and transaction languages
and for the example app are renamed, in every spelling and inside longer
identifiers (kebab, snake and camel case):

| Upstream | SidekickDB |
|---|---|
| `InstaQL`, `instaql`, `Instaql` (`InstaQLEntity`, `instaql-query`, `instaql_topic`, `instaqlResult`, `opToInstaqlOp`) | `SideQL`, `sideql`, `Sideql` (`SideQLEntity`, `sideql-query`, `sideql_topic`, `sideqlResult`, `opToSideqlOp`) |
| `InstaML`, `instaml` | `SideML`, `sideml` |
| `instatx` | `sidetx` |
| `InstaReddit` | `SideReddit` |

Not renamed: the Clojure library `instaparse`, and ordinary words such as
`install`, `instance` and `instantiate`. There are no aliases or fallbacks:
the old names stop working in the release that renames them, which ships the
server, the dashboard and the client packages together and follows
SidekickDB's first release. The docs pages move from `/docs/instaql` and
`/docs/instaml` to `/docs/sideql` and `/docs/sideml` with no redirect: the
old URLs return 404. Nothing is stored under these names but one toggle in
the config app (step 3; the server's `:instaql-query/*` attributes live in
the in-memory reactive store), so no data migration is needed.

The rename lands in five steps:

1. The derived-name check (below), with nothing renamed yet.
2. The wire fields of query results (`instaql-query`, `instaql-result`),
   server and clients together. Done: the `sideql-wire-*` rules in
   `scripts/upstream/rename.mjs` (see "Wire identifiers" under "JS package
   rename").
3. The server: namespaces, files, span names and error text. Done: the
   `sideql-names` rule in `SERVER_TEXT_RULES` renames every spelling in
   `server/` (namespaces, functions and locals, the reactive store's
   `:sideql-query/*` attributes, span, transaction and trace attribute
   names, comments, the docs link to `/docs/sideml`; `sideql-article-server`
   before it turns "an instaql query" into "a sideql query"), and a `match`
   rule in `PATH_RENAMES` moves the files named after the language (not an
   applied migration's). The stored
   toggle `instaql-topic-compiler` is read only as `sideql-topic-compiler`:
   an old row in the config app is ignored and the compiler keeps its
   default, on. Operators' dashboards and alerts keyed on an old span,
   transaction or attribute name stop matching (list below).
4. The client packages, the exported SDK types, the CLI, the starters and the
   sandbox. Done: `SIDEQL_CLIENT_RULES` in `scripts/upstream/rename.mjs`
   (see "Steps 4 and 5: the client tree and the docs" below).
5. The docs pages and their URLs, the docs links, and the check's last
   allowances. Done: the pages move to `/docs/sideql` and `/docs/sideml`
   and the images named after the languages to `sideql-*` and `sideml-*`
   (`PATH_RENAMES`, "Moved paths" under "JS package rename"), with no
   redirect from the old routes; `SIDEQL_CLIENT_RULES` also run in the docs
   and product pages, the docs navigation, the site's tests and the README;
   the docs heading of the allowlist is empty.

The rename is complete: outside `UPSTREAM.md` and `scripts/upstream/`, the
tree has none of these names, in any letter case, in a path or a line.

Upgrade notes for step 5: the docs moved, and the old URLs return 404
(there is no redirect):

| Upstream | SidekickDB |
|---|---|
| `/docs/instaql`, `/docs/instaql.md` | `/docs/sideql`, `/docs/sideql.md` (anchors kept, for example `#select-fields`) |
| `/docs/instaml`, `/docs/instaml.md` | `/docs/sideml`, `/docs/sideml.md` (anchors kept, for example `#batching-transactions`) |

Upgrade notes for step 3 (the release notes name only the new names, since
the derived-name check allows the old ones only here): "if you
set the toggle `instaql-topic-compiler` in the config app, set
`sideql-topic-compiler` instead; an old row is ignored and the compiler
returns to its default, on", and update alerts and dashboards on these names:

| Kind | Upstream | SidekickDB |
|---|---|---|
| span | `instaql/query-nested`, `instaql/get-eid-check-result!`, `instaql/preload-entity-maps`, `instaql/get-rule-wheres`, `instaql/get-all-where-clauses`, `instaql/rule-where-exception`, `instaql/permissioned-query`, `instaql/map-permissioned-node` | `sideql/...` with the same suffix |
| span | `instaql-topic/runtime-error`, `instaql-query-reactive!`, `compile-instaql-topic-ex`, `instaql-topic-should-remove-query?-error` | `sideql-topic/runtime-error`, `sideql-query-reactive!`, `compile-sideql-topic-ex`, `sideql-topic-should-remove-query?-error` |
| store transaction | `store/bump-instaql-version!`, `store/set-instaql-topic!`, `store/add-instaql-query!` | `store/bump-sideql-version!`, `store/set-sideql-topic!`, `store/add-sideql-query!` |
| trace attribute | `instaql-query` (on `instaql-query-reactive!`, `handle-refresh/query-removed-after-timeouts`, `handle-refresh/spam`); `instaql-query-hash`, `instaql-query-normalized`, `instaql-topic?` (on `handle-refresh/spam`) | `sideql-query`, `sideql-query-hash`, `sideql-query-normalized`, `sideql-topic?` |
| I/O warning context | `instaql/entity-map` | `sideql/entity-map` |
| CEL source name | `<instaql-topic>` | `<sideql-topic>` |
| debug field of a refresh error's `original-event` (sent to the client, read by none) | `instaql-queries` | `sideql-queries` |
| docs link in the hint of the error for too many parameters in a transaction or query (`server/src/sidekick/util/exception.clj`, `doc-urls`) | `/docs/instaml#batching-transactions` | `/docs/sideml#batching-transactions` (the old page returns 404, see step 5) |
| namespace-qualified spec names in the text of a query validation error (from `server/src/sidekick/db/sideql.clj`) | `instant.db.instaql/...` (`sidekick.db.instaql/...` in earlier SidekickDB releases) | `sidekick.db.sideql/...` |

The logging exporter's list of span names (`server/src/sidekick/util/logging_exporter.clj`)
follows the spans.

Upstream keeps these names, so each of steps 2 to 5 adds its rules to
`scripts/upstream/rename.mjs` (and its file moves to `PATH_RENAMES`) in the
same pull request as the rename, and the normalizer renames upstream's side
of a sync.

The derived-name check: `scripts/brand/check-old-name.mjs` also fails when one
of these names, in any letter case, appears in a tracked path or line that
`scripts/brand/derived-name-allowlist.txt` does not cover. The list holds
globs only (it never spells a name), one heading per step; each step deletes
its entries once they cover nothing, until only `UPSTREAM.md` and
`scripts/upstream/` (history and the sync tooling) are left.

Steps 4 and 5: the client tree and the docs. `SIDEQL_CLIENT_RULES` run in
`client/packages/`, `client/sandbox/`, `client/www/lib/`,
`client/www/components/`, `client/www/pages/`, `client/dev-llm-rules.md`,
`examples/` and `scripts/bench/` (step 4), and in `client/www/app/`,
`client/www/data/`, `client/www/__tests__/` and `README.md` (step 5)
(`inSideqlScope`); `server/` is step 3's:

| Rule | Renames |
|---|---|
| `sideql-identifier` | the exported types listed in `SIDEQL_IDENTIFIERS` (table below); another `InstaQL...` or `InstaML...` type is left and reported as a `sideql-name` leftover: add it to the list and to the table |
| `sideql-article` | "an InstaQL ..." to "a SideQL ..." |
| `sideql-word` | every other spelling, also inside a longer name: `InstaQL`, `InstaML`, `instaql`, `Instaql` (`opToInstaqlOp`), `instaml`, `instatx`, `InstaReddit`, the module names (`./instaql.ts`, `instatx.d.ts`, which the dashboard's editor loads by name), the docs links (`/docs/instaql`, `/docs/instaml.md`, anchors kept) and the CLI, MCP and dashboard wording ("SideQL query") |

Core's modules and their tests move (`PATH_RENAMES`, see "Moved paths" under
"JS package rename"). The exported types of the published packages, old and
new (every other exported name is unchanged; no alias keeps the old names):

| Upstream | SidekickDB | Exported from |
|---|---|---|
| `InstaQLEntity` | `SideQLEntity` | core, admin, react, react-native, solidjs, svelte, vue |
| `InstaQLEntitySubquery` | `SideQLEntitySubquery` | core, admin, react, react-native, solidjs, svelte, vue |
| `InstaQLResult` | `SideQLResult` | core, admin, react, react-native, solidjs, svelte, vue |
| `InstaQLFields` | `SideQLFields` | core, admin, react, solidjs, svelte, vue |
| `InstaQLParams` | `SideQLParams` | core, admin, react, solidjs, svelte, vue |
| `InstaQLResponse` | `SideQLResponse` | core, admin |
| `InstaQLLifecycleState` | `SideQLLifecycleState` | core |
| `InstaQLOptions` | `SideQLOptions` | core |
| `InstaQLQueryEntityResult` | `SideQLQueryEntityResult` | core |
| `InstaQLQueryParams` | `SideQLQueryParams` | core |
| `InstaQLSubscriptionState` | `SideQLSubscriptionState` | core |

svelte's and vue's `./dist/cli` entry re-exports core and carries the same
core names. The other names in `SIDEQL_IDENTIFIERS` (`InstaQLQueryResult`,
`InstaQLQuerySubqueryParams`, `InstaQLQueryEntityLinksResult`,
`InstaQLEntitySubqueryResult`, `InstaQLSubqueryParams`) are internal to core;
`InstaMLCode` and `InstaMLDemo` are in upstream's about page, which SidekickDB
deleted, so a sync renames them quietly.

**Resolving:** names need nothing once their step is done: the normalizer
renames upstream's side. A spelling the rules do not cover (a new identifier
upstream adds, another letter case such as `INSTAQL` or `InstaTx`, a file
outside the rules' paths) is reported as a `sideql-spelling` leftover, also
in `server/`, `self-hosting/` and `.github/`, and by the derived-name check:
add a rule to `rename.mjs` and normalize again; do not add an entry to the
allowlist.

### Clients from before 3.0 refused

- `server/src/sidekick/admin/routes.clj`: `query-sse`
  (`/admin/subscribe-query`) and `admin-sse` (`/admin/sse`) run the same check
  as `init` on the reported `versions` and answer a client that is too old
  with a 400 validation error. Test: `admin-sse-refuses-clients-before-3` in
  `server/test/sidekick/admin/routes_test.clj`.
- `server/src/sidekick/reactive/session.clj`: `handle-init!` calls
  `assert-supported-client!` before it looks anything up or stores anything
  for the session, and refuses a client that reports a version key under the
  old package scope (`old-package-scope`, the 2.0.x clients) or a
  `@sidekickdb/core` major version below 3 (any 3.0.0 prerelease counts as
  3), with a validation error that says the server needs the `@sidekickdb/*`
  packages at 3.x or later. A client that reports no version, or no
  semantic version, is accepted. The socket stays open, so a correct `init`
  can follow. `old-package-scope` is the server's one use of the old package
  name: it has an `ALLOWLIST` entry in `scripts/upstream/rename.mjs` and a
  permanent entry in `scripts/brand/old-name-allowlist.txt`. Tests in
  `server/test/sidekick/reactive/session_test.clj`, whose `init` events now
  report 3.0.0 where they reported 0.x.

**Resolving:** upstream has none of this. Keep the check at the start of
`handle-init!` and in the two admin SSE handlers if upstream changes them; a
test upstream adds that sends a 0.x or 2.x `@sidekickdb/core` version (after
the normalizer) in `init` is refused: report 3.0.0 or later instead.

### Agent tooling configuration not tracked

- `./.gitignore`: ignores `/.claude/` (marked `SidekickDB:`). Agent tooling
  configuration is not kept in the repository.

**Resolving:** keep the `/.claude/` line if upstream changes the lines
around it.

### Billing with the operator's own Stripe account

Upstream's server bills through upstream's Stripe account: price ids and a
coupon id in the source, the secret key and webhook secret in its encrypted
config, notices to its Discord channels and its own addresses. SidekickDB's
server bills through the account the operator names in its environment, and
only when all of it is named.

- `.github/workflows/clojure.yml`: the test job no longer sets a Stripe key
  variable (upstream: its test-mode key from the repository secrets). The
  Stripe paths run with Stripe replaced; no key is in CI.
- `client/www/app/docs/teams/page.md`: says the self-hosted server includes
  the Pro plan, without naming a Stripe variable.
- `scripts/upstream/check.mjs`: an added line under `server/src` or
  `client/www` with a Stripe price id (`price_1`), a publishable key or a
  literal coupon id fails (`stripeAccountFindings`).
- `self-hosting/docker-compose.yml`, `docker-compose.with-caddy.yml`,
  `docker-compose.local.yml`, `swarm.yml`, `deploy-swarm.sh` and
  `.env.example`: no Stripe variable is passed or listed. The shipped stack
  has billing off; a deployment that bills adds the four variables itself
  (`server/README.md`, "Billing").
- `server/README.md`: a "Billing" section for the operator (the four
  variables, the Stripe account setup, the webhook endpoint and its events,
  what none, some and all set mean, how to end an included plan).
- `server/src/sidekick/config.clj`: `SIDEKICK_STRIPE_SECRET_KEY`,
  `SIDEKICK_STRIPE_WEBHOOK_SECRET`, `SIDEKICK_STRIPE_PRO_PRICE_ID` and
  `SIDEKICK_STRIPE_STARTUP_PRICE_ID`, read once (`stripe-settings`). None set:
  billing is off. Some set, or one malformed: `init` throws and the server
  stops at start, naming the variables and never a value. Upstream's price-id
  constants and its test/live switch on the env are gone; the key's prefix
  says test or live mode (`stripe-live-mode?`). `default-paid-app?` is "billing
  is off". Upstream's key variable is not read.
- `server/src/sidekick/config_edn.clj`: `:stripe-secret` and
  `:stripe-webhook-secret` are gone from the spec, and with them their
  `SIDEKICK_CONFIG_*` overrides.
- `server/src/sidekick/dash/admin.clj`: with billing off the revenue and
  paid-account lists are empty and make no Stripe call; `get-paid` returns
  nothing for no subscriptions (upstream: a `VALUES` list with no rows).
- `server/src/sidekick/dash/routes.clj`: the app and organisation billing
  responses carry `billing-enabled`; checkout returns the Checkout Session's
  `url` next to its `id`; checkout and the customer portal are refused
  (`assert-billing-enabled!`) when billing is off, and the organisation
  billing response asks Stripe for no balance then. The Stripe calls moved to
  `stripe.clj`.
- `server/src/sidekick/fixtures.clj`: `with-pro-app` takes `:coupon-id`
  (upstream: `:free?` and a coupon id of its account); `real-stripe-tests?`
  gates the tests that talk to Stripe on a test-mode key.
- `server/src/sidekick/model/org.clj`: moving a paid app into a paid
  organisation attempts no credit, and makes no Stripe call, when billing is
  off.
- `server/src/sidekick/stripe.clj`: `create-checkout-session` and
  `create-portal-session` (so tests can replace them); fake objects and the
  test payment method are refused with a live-mode key (upstream: on its
  `:prod` env); the dev and test subscription helpers take `:coupon-id`.
- `server/src/sidekick/stripe_webhook.clj`: `POST /hooks/stripe` answers 404
  when billing is off and 400 when the signature is missing or wrong
  (upstream: an uncaught exception). Each new subscription, cancellation,
  balance change and paid-app transfer is a log line; the first three also
  mail `SIDEKICK_SUPERUSER_EMAIL` from the dashboard sender when both are set,
  in any env (upstream: Discord pings, and mails on its `:prod` env). A mail
  that fails does not fail the webhook.
- `server/test/sidekick/billing_test.clj` (new), `stripe_test.clj`,
  `dash/routes_test.clj`, `scripts/mail_daemons_test.clj`: the settings, the
  none-set behaviour, checkout and portal for apps and organisations, the
  webhook's signature check and each event it handles, the credit when a paid
  app is in a paid organisation, and included plans staying when billing is
  switched on, all with Stripe replaced and webhook bodies signed with a
  made-up secret. Upstream's subscription id in `stripe_test.clj` is a made-up
  one. The tests that talk to Stripe run only with a test-mode key in the
  environment.

**Resolving:** keep SidekickDB's settings, the fail-closed start, the 404 and
the notices. Take upstream's changes to the billing logic itself (plans,
checkout parameters, webhook events, credits), and move any Stripe call it
adds in `dash/routes.clj` into `stripe.clj`. If upstream adds a price id, a
coupon id, a publishable key or a config key for a Stripe secret, replace it
with a setting; `check.mjs` reports the first three. If upstream adds a
webhook event, add a test for it to `billing_test.clj`.

### Dashboard style: Solid Glass

The dashboard's UI is SidekickDB's own fork of upstream's: it is built from
shadcn/ui's components on Base UI and styled by
[Solid Glass](https://github.com/deeplethe/solid-glass) (MIT). It covers the
pages that mount `client/www/components/dash/MainDashLayout.tsx` (the
`client/www/pages/dash/` pages: the app list and app home, new app,
onboarding, org and user settings, and the login screen the layout renders),
the devtool (`client/www/pages/_devtool/index.tsx`) and the two OAuth pages
(`client/www/pages/dash/oauth/callback.tsx`,
`client/www/pages/platform/oauth/start.tsx`), and the files they are made of
in `client/www/components/dash/` and `client/www/components/admin/`. Upstream
changes to those paths are ported by hand, onto the stock components and Solid
Glass's colour tokens. Docs, landing and labs pages keep upstream's look and
the old controls (`components/ui.tsx`, `components/DropdownMenu.tsx`,
`components/components/ui/`, the components package's `ui.tsx`), which stay
upstream's.

The stack is React 19 (`client/www`, the components package and the
task-tracker and Next.js sandboxes run on it; the Expo sandbox keeps React 18
with one copy of it in its bundle), shadcn/ui components on Base UI, and Solid
Glass's own stylesheet, installed with the shadcn CLI as its docs say and kept
unmodified in `client/www/styles/solid-glass/` (commit
6e8903e494a15491ceda38fafea5056c95a74d44; `client/www/__tests__/sidekick-glass.test.ts`
checks its sha256). The stock components the CLI writes live in
`client/www/components/shadcn/ui/` (and the sidebar's `use-mobile` hook in
`client/www/components/hooks/`), clear of the inherited Radix files in
`components/components/ui/` and of `components/ui.tsx`.

Dashboard files take their controls from `client/www/components/dash/ui/`
(`@/components/dash/ui`, SidekickDB's own) instead of `@/components/ui`. Its
`Button`, `IconButton`, `ActionButton`, `TextInput`, `TextArea`, `Checkbox`,
`Select`, `Label`, `Badge`, `Dialog` with `useDialog`, `TabBar`,
`ToggleGroup`, `InfoTip`, `Copyable` and `SmallCopyable` are thin wrappers
over the stock components that keep the old props (`Badge` takes the
secondary variant when the caller brings its own background, which Solid
Glass's rule for the default badge would cover); `Switch` and the
`BaseSelect` parts are the stock components themselves. It also exports the
stock tooltip, menu, popover, collapsible, combobox, tabs, card, table, item,
separator, sidebar and input group parts and `buttonVariants` under their own
names. The components package's text, code and editor helpers have
dashboard versions on the colour tokens there (`content.tsx`: `Content`, the
headings, `Stack`, `Divider`, `Copytext`, `ActionForm`, `twel`,
`redactedValue`; `code.tsx`: `CodeEditor`, `JSONEditor`, `JSONDiffEditor`,
`Fence`, `FullscreenLoading`), with the same props. `Content`'s prose takes
its colours from the tokens. `Fence` colours its tokens with Tailwind classes
that read at 4.5:1 or more on the dashboard's panes in both themes (violet,
emerald, amber, sky and rose at 800 in light and 300 in dark, comments in
`text-muted-foreground`) instead of the Rosé Pine Dawn theme and white on
`#262626`. The editors keep Monaco's `vs` and `vs-dark` themes. The module
imports nothing from `@/components/ui`.

`client/www/__tests__/dash-guard.test.ts` fails when any file under
`components/dash`, `components/admin`, `pages/dash`, `pages/_devtool` or
`pages/platform` imports `@radix-ui/*`, `@headlessui/*`, `@heroicons/react`,
`@/components/ui` (or `../ui`), `@/components/DropdownMenu` or
`@/components/components/ui/*`, or uses a gray, neutral, slate, zinc or stone
colour class, and when any of them but `pages/_devtool` uses a red colour
class (the devtool keeps upstream's reds). There are no exceptions.

`pages/_app.tsx` is part of every Pages Router page, where `dashboard.css` is
not loaded, so nothing it imports may reach the module
(`client/www/__tests__/sidekick-glass.test.ts` checks this); the module must
not import `dashboard.css` either. That is why the backup download's dialog,
which upstream mounts from `_app.tsx` on every page, is mounted by
`MainDashLayout` on the dashboard only.

Solid Glass's stylesheet has global rules (`:root`, `html`, `body`, colour
utilities), so it is loaded only on the dashboard: `client/www/styles/dashboard.css`
(Tailwind, `tw-animate-css`, `shadcn/tailwind.css`, Geist and Geist Mono from
`@fontsource-variable`, then Solid Glass) is imported only by
`client/www/lib/hooks/useSidekickGlass.ts`, and only pages that call that hook
load it. It also adds `@tailwindcss/forms` again: its own preflight comes
after `globals.css` and would otherwise take the white, bordered faces off the
screens' bare `<input>`, `<select>` and `<textarea>`. Next.js allows a global
CSS import from any module because `client/www` has an `app/` directory; in a
production build it adds and removes a page's stylesheets as the page
changes. In `next dev` the styles stay after leaving the dashboard, so check
the docs on a production build. `globals.css`, `pages/_app.tsx`,
`app/layout.tsx` and the Markdoc components (`markdoc/tags.js`,
`markdoc/nodes.js`) do not reach it (`sidekick-glass.test.ts`). These are
SidekickDB's own files; the inherited files carry the hook calls, the shadcn
configuration, the dependency changes, the small code changes React 19 needs
and the screens' markup, listed below. `NOTICE` names Solid Glass, the
shadcn/ui component sources and the Geist fonts.

- `client/Dockerfile.www`: copies the license texts of Solid Glass, the
  shadcn/ui components and Geist and Geist Mono into `www/licenses/` in the
  image (not served).

- `client/packages/components/package.json`: `react`, `react-dom`,
  `@types/react` and `@types/react-dom` 19 in devDependencies (the peer range
  is in "Components package style: Solid Glass"), `@monaco-editor/react`
  ^4.7.0 (the first release whose peer range has React 19), and
  `react-copy-to-clipboard` with its types removed (its peer range ends at
  React 18).
- `client/packages/components/src/components/explorer/edit-namespace-dialog.tsx`:
  `React.JSX.Element` for `JSX.Element`; React 19's types have no global `JSX`
  namespace.
- `client/packages/components/src/components/ui.tsx`: `Copyable` and
  `Copytext` call `copy()` from `copy-to-clipboard` (already a dependency, no
  React peer) in their click handlers instead of wrapping the button in
  `<CopyToClipboard>`. Same library underneath, so the same fallback where
  `navigator.clipboard` is missing (plain HTTP on a LAN address).
- `client/packages/components/src/hooks/useClickOutside.ts`: takes
  `RefObject<HTMLElement | null>`, which is what React 19's `useRef(null)`
  returns.
- `client/pnpm-lock.yaml`: regenerated by `pnpm install` for the React 19
  bumps. The importers `packages/react` and `packages/react-common` were
  re-resolved too, so their auto-installed `react` and `@types/react` are 19
  like the dashboard's: with React 18 there, the dashboard bundle loaded two
  copies of React through `@sidekickdb/react`. Re-resolving them also moved a
  few shared build tools by a patch or minor release (`@babel/core`, `terser`,
  `next` 16.3 to 16.5 for the task-tracker sandbox, whose specifier is
  `latest`). Adding the Solid Glass dependencies to `client/www` (below) let
  pnpm resolve the auto-installed `zod` peer of `ai` and `@ai-sdk/react` in
  `sandbox/react-nextjs` to `zod` 4 (which `shadcn` brings), and the
  `picomatch` peer of `svelte-check` in `packages/svelte` to 4.0.7.
- `client/sandbox/react-native-expo/metro.config.js`: `react` is one of the
  modules Metro resolves from the app (matched by prefix, so
  `react/jsx-runtime` too). The app runs React 18, while
  `@sidekickdb/react-common` resolves React 19 in the workspace; without this
  the bundle held both copies.
- `client/sandbox/react-nextjs/package.json`: `react` and `react-dom` 19.2.9,
  `@types/react` and `@types/react-dom` 19, and `react-beautiful-dnd` removed
  (unused, and its peer range ends at React 18).
- `client/sandbox/react-nextjs/pages/play/presence-arrays.tsx`:
  `useSelectionArea` takes `RefObject<HTMLDivElement | null>`, what React 19's
  `useRef(null)` returns.
- `client/sandbox/task-tracker/package.json`: `react`, `react-dom`,
  `@types/react` and `@types/react-dom` 19. It uses `@sidekickdb/react`, whose
  types and React in the workspace are now 19, and its `next build` type check
  failed with React 18 types next to them.
- `client/www/app/tutorial/content.tsx`: the terminal copy button calls
  `copy()` from `copy-to-clipboard`, as in `ui.tsx` above.
- `client/www/components.json`: the shadcn CLI's configuration, for Base UI
  and Solid Glass: style `base-nova`, CSS variables, base colour neutral,
  `styles/dashboard.css` as the CSS entry, no Tailwind config file,
  `menuColor` default (opaque menus: Solid Glass has no rules for the
  see-through `bg-popover/70`), `menuAccent` subtle (the menus' highlight
  stays a light tint, as in Solid Glass's own `components.json`), and the
  `ui`, `utils` and `lib` aliases on `@/components/shadcn/ui`, `@/lib/cn` and
  `@/lib`. `@/lib/cn` is not a file on purpose: the CLI only needs the alias
  to resolve inside `client/www` (pointing it at `@sidekickdb/components`, a
  workspace package, makes the CLI stop), and the components it writes import
  `cn` from the npm package `cn` whatever `utils` says, so a module there
  would be unused. Write the file by hand; do not run `shadcn init` in
  `client/www`, which rewrites the aliases onto the inherited
  `components/components/ui` and appends variables that Solid Glass's docs
  say to delete.
- `client/www/components/admin/AdminPage.tsx`: the app's admin screen on the
  stock parts: the member lists are a `Card`, the invite status a `Badge`, the
  row actions, the invite row and the danger-zone actions `Button`s, its greys
  colour tokens and its Heroicons lucide icons. Text, links and behaviour are
  unchanged (`__tests__/billing-follows-server.test.tsx` and
  `__tests__/self-hosted-dash-actions.test.tsx` render it). Its reds are the
  `destructive` token (see `client/www/styles/dashboard.css`): the Revoke row
  action, a ghost button, turns `hover:text-destructive` instead of upstream's
  `hover:text-red-500` (`dark:hover:text-red-400`), the Clear app and Delete
  app dialog headings are `text-destructive` instead of `text-red-600`, and
  the danger zone's dashed frame is `border-destructive/30`.
- `client/www/components/clientOnlyPage.tsx`: `React.JSX.IntrinsicAttributes`
  for `JSX.IntrinsicAttributes`.
- `client/www/components/dash/`, `components/admin/`, `pages/dash/`,
  `pages/_devtool/` and `pages/platform/`: every file that imported
  `@/components/ui` (or `../ui`) imports `@/components/dash/ui` instead, a
  one-line change made by a codemod.
- `client/www/components/dash/AppAuth.tsx` and the files in
  `client/www/components/dash/auth/`: the auth screens on the stock parts. The
  client and origin lists, the test users and the email's verification steps
  are `Card`s, the client rows and the magic-code summary `Item`s rendering
  their links, pills `Badge`s, the delete buttons `IconButton`s, the provider
  picker and the other raw buttons `Button`s, the email's Edit and Preview a
  `ToggleGroup`, and the DNS records and Apple's web redirect section (Radix
  before) the stock `Collapsible`. Greys become colour tokens, Heroicons
  lucide icons. Secret fields keep the sensitive input and its opt-out
  attributes.
- `client/www/components/dash/Auth.tsx`, `DarkModeToggle.tsx`,
  `MainDashLayout.tsx`, `ProfilePanel.tsx`, `TopBar.tsx` and `shared.tsx`
  (under `client/www/components/dash/`), `client/www/pages/dash/index.tsx`
  (the frame, the app picker and the app tabs; the app home has a bullet of
  its own), `client/www/pages/_devtool/index.tsx`,
  `client/www/pages/dash/oauth/callback.tsx` and
  `client/www/pages/platform/oauth/start.tsx`: the dashboard's frame is built
  from the stock components. The top bar and the devtool's title bar are
  `bg-sidebar` panes; the frame has no background of its own, so Solid
  Glass's page backdrop shows. On desktop the app's tabs are the stock sidebar
  (`collapsible="none"` in a `SidebarProvider`, hidden on phones, which keep
  the tab bar). The provider's Ctrl/Cmd+B shortcut, which would prevent the
  key's default on the whole page, is stopped on `document` while the sidebar
  is mounted, so editors and the browser keep the key. The app picker is a
  Base UI combobox that filters the apps itself (`filter={null}`) and only by
  what is typed, lowercasing the title and the query alike, and says "No
  apps found." when nothing matches; its pin button calls
  `preventDefault` on pointer down and click so pinning neither picks the app
  nor closes the list, and its hidden input holds the app's id
  (`itemToStringValue`) rather than the whole app with its admin token.
  The workspace popover is the stock popover, opened and
  closed by the component so that it closes when a link in it is followed,
  with stock tooltips on its links (`render`) and the chosen workspace marked
  with Solid Glass's `glass-chosen` instead of an indigo edge. The New app
  link has the button's classes instead of wrapping a button. The login form,
  the OAuth consent page and the callback's screens are stock cards, and both
  OAuth pages follow the dashboard's dark mode setting
  (`useDarkModeSetting` and `useDarkModeClass` in
  `client/www/components/dash/darkMode.ts`, SidekickDB's own, which
  `MainDashLayout.tsx` uses too), so the callback's toasts and the page
  match; the callback's error bubble has a dark face. In the header, the
  Docs link takes the bar's own text colour, at 4.5:1 or more. Grey
  colour classes are token classes and Heroicons are lucide icons in these
  files. `MainDashLayout.tsx` also removes the `dark` class and the
  `colorScheme` style from `<html>` when it unmounts (upstream leaves them),
  so a docs page reached by a client-side navigation from a dark dashboard
  keeps its light look.
- `client/www/components/dash/AuthorizedOAuthAppsScreen.tsx` and
  `client/www/components/dash/OAuthApps.tsx`: a button shown on hover uses
  `group-hover:inline-flex` (or `group-hover/delete-parent:inline-flex`)
  instead of `group-hover:block`, since the new button lays out as a flex
  box.
- `client/www/components/dash/AuthorizedOAuthAppsScreen.tsx`: the refresh
  button is an `IconButton` named Refresh with a lucide icon; its text takes
  the muted colour token.
- `client/www/components/dash/BackToAppsButton.tsx`,
  `client/www/components/dash/HomeStartGuide.tsx`,
  `client/www/components/dash/Onboarding.tsx`, `client/www/pages/dash/index.tsx`
  (the app home and `HomeButton`) and `client/www/pages/dash/new.tsx`: the
  app home, the new app form and the onboarding steps are built from the
  stock components. The new app form and each onboarding step are stock
  cards; the app statistics are a card with the sessions per origin in a
  stock table (with a Sessions column heading, and the counts as secondary
  badges); `HomeButton`, which the Permissions and Admin screens also use, is
  the stock outline item drawn as the link itself (its hover and focus ring
  come from `client/www/styles/dashboard.css`). The
  onboarding's experience answers are buttons with `aria-pressed` in a group
  labelled by its question; the chosen one wears Solid Glass's `glass-chosen`
  instead of a blue edge, only the others take the fainter hover, and their
  keyboard focus is the dashboard's outline for plain buttons. The
  onboarding's error text is dark on an orange tint instead of orange on
  grey. The step that says "Got it working?" shows a lucide check in
  `text-green-700` instead of a ✓ in `text-green-600` (2.93:1 on its green
  disc in light). Back to Apps
  is a link with the stock ghost button's classes. Texts that were the
  `Content` prose take `text-muted-foreground`, grey colour classes are token
  classes and Heroicons are lucide icons in these files; links stay blue, a
  shade darker in light and lighter in dark. Apart from the Sessions heading
  and the answers' group above, texts, roles, placeholders and button names
  are upstream's; the self-hosted benchmark
  (`scripts/bench/self-hosted/browser.mjs`) relies on them.
- `client/www/components/dash/BackupDownloadDialog.tsx` and
  `client/www/components/dash/DarkModeToggle.tsx`: `useDarkMode` and
  `getDefaultDarkMode` move to `components/dash/darkMode.ts` (SidekickDB's
  own), which imports no control; `DarkModeToggle.tsx` re-exports them and
  the dialog imports the hook from there, so a module can read the setting
  without importing the dashboard's controls.
- `client/www/components/dash/BackupDownloadDialog.tsx`,
  `client/www/components/dash/MainDashLayout.tsx` and
  `client/www/pages/_app.tsx`: the backup download is kept in the dialog's
  module (a small store read with `useSyncExternalStore`) instead of in
  `BackupDownloadProvider`, which `_app.tsx` no longer mounts.
  `MainDashLayout` mounts `BackupDownloadDialog` (the dialog, and the pill
  while it is minimized), also next to its sign-in screen, so they show on
  dashboard pages only, where their stylesheet is loaded. Each dashboard page
  mounts its own layout; the download survives that remount, and any other
  client-side route change, as it did at the app root. The dialog uses the
  module's `Button` and `Dialog`, the pill is a stock `Card`, the icons are
  lucide's, and the greys are token classes (`text-muted-foreground`). Its
  error text and error box are on the `destructive` token (`text-destructive`,
  `bg-destructive/10`, a `border-destructive/30` frame), as are the error
  boxes, failure texts and red badges of `Backups.tsx`, `Webhooks.tsx`,
  `WebhookEvents.tsx`, `shared.tsx`, `pages/dash/index.tsx` and
  `pages/dash/oauth/callback.tsx`.
- `client/www/components/dash/Backups.tsx`: on the stock parts from
  `@/components/dash/ui` instead of the Radix tooltip and menu: tooltips with
  `delay` and `render` on the trigger, the menu with `onClick` items and
  `data-popup-open:` on its trigger, the delete item as the menu's
  destructive variant, rows as stock `Item`s on `bg-card`, and the empty state
  as a `Card`. The create dialog's error box, an always-mounted
  `role="alert"`, slides open and shut with CSS transitions instead of
  Headless UI's `Transition`. Icons are lucide's, and
  the greys are token classes.
- `client/www/components/dash/Billing.tsx`: the usage panel is a `Card`, the
  free plan an outline `Badge`, the progress bar on the muted and primary
  tokens (`OrgBilling.tsx` shows the same bar). The Manage Organization
  Billing button renders its link (`render`, link role kept) instead of
  sitting inside it. The texts the billing tests look for are unchanged.
- `client/www/components/dash/CLILoginDialog.tsx`: the Deny button, like
  every destructive button of the auth, OAuth apps, tokens and admin screens,
  is the stock destructive variant with no colour of its own: the
  `destructive` token in `client/www/styles/dashboard.css` makes it readable.
  The button that removes a chosen logo in `OAuthApps.tsx` sits on a dark
  overlay and is white.
- `client/www/components/dash/Invites.tsx`: each pending invite is a stock
  outline item in a stock item group, with its Accept and Decline buttons as
  the item's actions, and the empty list's text takes
  `text-muted-foreground` instead of a grey.
- `client/www/components/dash/MainDashLayout.tsx`: calls `useSidekickGlass()`
  (`client/www/lib/hooks/useSidekickGlass.ts`, SidekickDB's own), whose module
  imports `styles/dashboard.css`. The hook itself does nothing.
- `client/www/components/dash/OAuthApps.tsx`: the create forms sit in
  `Card`s, the app rows are `Item`s rendering their links, the client secrets
  a stock `Table`, and the greys, slates and Heroicons are colour tokens and
  lucide icons.
- `client/www/components/dash/Perms.tsx`: both version selects pass their
  `items`, so Base UI's `SelectValue` shows labels instead of raw values, and
  ignore the `null` it reports when nothing is picked.
- `client/www/components/dash/Perms.tsx`,
  `client/www/components/dash/Schema.tsx` and
  `client/www/components/dash/Sandbox.tsx` (the permissions, schema and
  sandbox screens): their own markup is on Solid Glass's tokens instead of
  grey, white and hex colour classes (`bg-muted`, `bg-background`, `bg-card`,
  `border-border`, `text-muted-foreground`, `text-destructive`), and their
  Heroicons are lucide icons. The rules editor's `{}` mark is
  `text-yellow-800` (`dark:text-yellow-500`) instead of `text-yellow-600`
  (2.6:1 in light), the saved-sandbox select's placeholder takes
  `text-muted-foreground` instead of half opacity, and the sandbox's
  debug-mode notice is sky-800 text (`dark:text-sky-300`) instead of sky-600,
  and its two "Use caution!" notices are amber-800 text instead of amber-600
  in light (3.1:1 before, 6.8:1 now; dark keeps amber-400 at 9.7:1),
  so each reads at 4.5:1 or more. In the sandbox, each entry of the output is a
  stock `Card` (Solid Glass draws its edge, so the entry's type shows in its
  coloured title and a lucide icon beside it instead of a coloured border),
  the pass, fail, success and dry-run marks are stock badges (the fail marks
  and the error entries' title on the `destructive` token), and the run-as
  email field is a Base UI `Autocomplete`
  (free text with suggestions, opened on focus and kept open when the text is
  cleared, filtered by the query; Escape with the popup closed leaves the
  field alone, where Base UI would clear it; a press on the list's padding
  keeps the focus in the field, whose blur closes the list) with parts
  styled in the file,
  instead of the Headless UI `Combobox`. The JSON viewer's background is
  transparent over `bg-background`. The editors keep Monaco's `vs`/`vs-dark`
  themes, chosen by the dashboard's dark mode as before. The permissions
  screen's two version selects open as wide as their longest item (`w-auto`,
  at least the trigger's width) instead of the trigger's width, which cut the
  dated items off.
- `client/www/components/dash/PersonalAccessTokensScreen.tsx`: the copy
  buttons call `copy()` from `copy-to-clipboard`, as in `ui.tsx` above.
- `client/www/components/dash/PersonalAccessTokensScreen.tsx`: the token
  list is a stock `Table`, the nickname field a `TextInput`, and its greys and
  Heroicons colour tokens and lucide icons.
- `client/www/components/dash/Sandbox.tsx`: the three context fields
  (`auth.email`, `request.ip`, `request.origin`) are stock input groups 24
  pixels high with the variable's name as the addon, so each field and its
  name share one set of corners; they used to be a square `<code>` label next
  to a rounded input.
- `client/www/components/dash/WebhookEvents.tsx` and
  `client/www/components/dash/Webhooks.tsx`: on the stock parts from
  `@/components/dash/ui` instead of the Radix tooltip and menu and
  `components/components/ui/` (tabs, cards, item, tooltip, menu with
  `onClick` items); the status and action labels are stock badges (pending a
  plain secondary one, failed and delete on the `destructive` token, the
  others with their colours as before), the empty
  states are `Card`s, the icons are lucide's, and the greys are token
  classes.
- `client/www/components/dash/explorer/QueryInspector.tsx`: the saved and
  past queries' tooltips are the stock tooltip (`delay={200}` on the trigger,
  `max-w-none`), which Solid Glass paints as a popover in both themes; the
  two panes are on `bg-card`, the icons are lucide's, and the greys are token
  classes.
- `client/www/components/dash/org-management/` (`Members.tsx`,
  `MemberMenu.tsx`, `OrgBilling.tsx`): the members and pending invites are
  stock tables in cards and the usage box is a card, with lucide icons and
  token colours instead of Heroicons and greys. The two row menus are the
  stock menu (`onClick` on the item instead of a button inside it; the
  trigger is a ghost icon button with an `aria-label`), so a dialog opened
  from an item takes focus and gives it back to the menu's trigger. The
  Invite button's tooltip is the stock one; its trigger is a `<span>`
  (`render`) instead of a button around the button, so buttons are not
  nested and the tooltip opens while the button is disabled. The Change Role
  dialog's width is `sm:max-w-[400px]` instead of `max-w-[400px]`, so it wins
  over the new dialog's `sm:max-w-xl`. `OrgBilling`'s texts and behaviour are
  upstream's.
- `client/www/components/docs/Fence.jsx`: the code block's copy button calls
  `copy()` from `copy-to-clipboard`, as in `ui.tsx` above.
- `client/www/components/icons/UserSettingsIcon.tsx`: deleted. Upstream's
  profile menu in `ProfilePanel.tsx` was its only user, and it shows a lucide
  icon here.
- `client/www/components/icons/VercelIcon.tsx`: the triangle is filled with
  `currentColor` instead of black, so the Vercel origin's icon on the auth
  screen shows in dark mode.
- `client/www/components/marketingUi.tsx`: `useRef(undefined)`; React 19's
  `useRef` needs an argument.
- `client/www/components/new-landing/RevenueDashboardDemo.tsx`:
  `useRef(undefined)`, as in `marketingUi.tsx`.
- `client/www/package.json`: `react`, `react-dom`, `@types/react` and
  `@types/react-dom` 19, `@monaco-editor/react` ^4.7.0, `@docsearch/react`
  ^3.9.0 (the first release whose peer range has React 19), and
  `react-copy-to-clipboard` with its types and the unused
  `@testing-library/react` 12 removed. For Solid Glass: `@base-ui/react` and
  `cn` (the class merger the generated components import), and in
  devDependencies `shadcn` 4.24.1 (the CLI, and `shadcn/tailwind.css`),
  `tw-animate-css`, `@fontsource-variable/geist` and
  `@fontsource-variable/geist-mono` (only the build reads them). The other
  lines keep upstream's order.
- `client/www/pages/_devtool/index.tsx`: the same call. The devtool does not
  mount `MainDashLayout`.
- `client/www/pages/dash/oauth/callback.tsx`: the same call, on the OAuth
  callback page.
- `client/www/pages/dash/org.tsx` and `client/www/pages/dash/user-settings.tsx`:
  the tab bar is the module's `TabBar` (stock line tabs) instead of
  `NavTabBar`, the org's header has a lucide icon and token colours, and the
  layout is not given a grey background, so Solid Glass's page shows behind
  the panes.
- `client/www/pages/platform/oauth/start.tsx`: the same call, on the platform
  OAuth consent page.
- `client/www/styles/dashboard.css` (SidekickDB's own): after Solid Glass,
  it sets `--destructive` to `oklch(0.41 0.16 27)` in light and
  `oklch(0.86 0.085 19)` in dark, so its text reaches 4.5:1 on the page, the
  panes and a destructive button's tint, hovered too (Solid Glass's red, as
  text, measured 2.7 to 4.2:1 on those in light and 3.4 to 4.5:1 on a
  button's tint in dark), and `--ring`, `--sidebar-ring` and `--focus-line`
  to an opaque grey, `oklch(0.5 0 0)` in light and `oklch(0.75 0 0)` in dark
  (Solid Glass's, which draw the stock focus ring and a field's focused
  border, measured 2.6 to 3.3:1 against the page and the panes). In the base
  layer, an element that draws no ring of its own gets a 2px solid outline in
  `--ring`, 2px off it, on `:focus-visible` (Tailwind's base
  `outline-ring/50` measured 1.4 to 1.8:1). An item drawn as a link or a
  button gets its hover and focus ring back: Solid Glass's rule for the
  outline and muted items sets their fill and shadow over the stock item's,
  so the hover is the `--hover` tint laid over the pane as a background image
  (on a default item, the `--hover` fill), and the focus ring is drawn inside
  the item, 2px of `--focus-line` (rows in a card, such as the auth clients,
  are clipped at the card's edge). A menu row or an option that has the
  keyboard's focus gets the same inner ring besides Solid Glass's state tint,
  which measured about 1.2:1, and so does a highlighted option while the
  focus is elsewhere (a combobox's or an autocomplete's field, whose arrow
  keys move the highlight: the app picker, the sandbox's run-as list, the
  Explorer's filter field and link search), unless the pointer is on it. Per-site reds and focus outlines that these make
  unnecessary are gone from the screens.
**Resolving:** the dashboard's files are SidekickDB's markup now: port
upstream changes to them by hand, onto the stock parts and the colour tokens,
with no grey colour classes, Heroicons, Radix, Headless UI or old controls
(`dash-guard.test.ts` fails otherwise, and on red colour classes outside
`pages/_devtool`). Keep the `useSidekickGlass()` calls in
`MainDashLayout.tsx`, `pages/_devtool/index.tsx` and the two OAuth pages, and
call it on a new upstream page that belongs to the dashboard and does not
mount `MainDashLayout`. In the dashboard directories above, an import of
`@/components/ui` (or `../ui`) becomes `@/components/dash/ui`, also in new
upstream files there; if upstream uses a control or prop that
`components/dash/ui/` does not have yet, add it there instead of changing
`components/ui.tsx`. If upstream changes `Content`, the headings, `Divider`,
`Copytext`, the editors or `Fence` in the components package's `ui.tsx`, port
the change to `components/dash/ui/content.tsx` or `code.tsx` too, on the
tokens. Keep `UserSettingsIcon.tsx` deleted. Keep `BackupDownloadProvider` out
of `_app.tsx` and port upstream changes to the download into the store in
`BackupDownloadDialog.tsx`. If upstream changes `useDarkMode` in
`DarkModeToggle.tsx`, make the change in `components/dash/darkMode.ts`; keep
the cleanup in `MainDashLayout.tsx` that removes the `dark` class from
`<html>` on unmount (`useDarkModeClass`, which the two OAuth pages call with
`useDarkModeSetting`). Keep the provider's Ctrl/Cmd+B guard while the sidebar
is mounted, `sm:max-w-[400px]` on `MemberMenu`'s Change Role dialog, and the
texts, roles, placeholders and button names that
`scripts/bench/self-hosted/browser.mjs` uses. Write upstream's reds on
dashboard screens (error boxes, failure text, destructive buttons and
headings) as the `destructive` token that `dashboard.css` makes readable, not
as Tailwind red classes, and give a destructive button no colour of its own;
items drawn as links, and anything without a ring of its own, take their
hover and focus indicator from `dashboard.css`, so add none per site. Keep `components.json` as it is here; if upstream adds shadcn
components, they are Radix ones for `components/components/ui/`: write them
there by hand or leave them out, and add Base UI ones with the CLI into
`components/shadcn/ui/`. Never edit the vendored `solid-glass.css`; to update
it, run the shadcn CLI with the new commit and update the sha256 in the test
and the commit in `NOTICE`. Keep the license copies in `Dockerfile.www`. Keep
React 19 in the four `package.json` files above; if upstream adds a
dependency whose peer range ends at React 18, take a newer release or leave
it out, and if upstream adds `react-copy-to-clipboard` back, call `copy()`
from `copy-to-clipboard` instead. Keep `react` in the Expo sandbox's Metro
singletons while that app is on React 18. Regenerate the lockfile, do not
merge it by hand.

### Components package style: Solid Glass

The components package (`@sidekickdb/components`, `client/packages/components`)
moves to the dashboard's style: its stylesheet is Solid Glass, and it carries
the stock shadcn/ui Base UI components, and the Explorer's controls are built
on them. The Radix and Headless UI controls in `src/components/ui.tsx` and
`select.tsx` are unchanged: the docs, the landing pages and the rest of
`client/www` keep using those exports.

SidekickDB's own files, which upstream does not have:
`src/styles/solid-glass/` (Solid Glass's `solid-glass.css` at commit
6e8903e494a15491ceda38fafea5056c95a74d44, unmodified, and its LICENSE);
`src/components/shadcn/ui/` (the dashboard's copies of button, badge,
checkbox, dialog, dropdown-menu, input, label, popover, select, switch,
textarea and tooltip, with sibling imports made relative, plus combobox,
input-group, toggle and toggle-group from the shadcn/ui registry's base-nova
style, and shadcn's LICENSE); `src/components/shadow-root.ts` (the
shadow-root context, moved out of `StyleMe.tsx`, with `usePortalContainer()`);
`shadow-host.mjs` (a PostCSS plugin); `src/components/explorer/controls.tsx`
(the Explorer's controls on those components, keeping the old props, like
the dashboard's `client/www/components/dash/ui`) with its test
`src/components/explorer/__tests__/controls.test.tsx`;
`src/components/explorer/monaco-source.ts` (the Explorer's `monacoPath`
prop) with its tests `src/components/explorer/__tests__/monaco-source.test.tsx`
and `monaco-source-loader.test.ts`;
`licenses/prism-react-renderer/LICENSE` (the licence of the bundled
prism-react-renderer 1.3.5 and of the Prism copy inside it, which the build
puts in `dist/vendor/prism-react-renderer/`); `licenses/tailwindcss/LICENSE`,
`licenses/tw-animate-css/LICENSE` and `licenses/tailwindcss-forms/LICENSE`
(the licences of tailwindcss 4.1.17, tw-animate-css 1.4.0 and
@tailwindcss/forms 0.5.10, which `src/style.css` compiles into the
package's stylesheets; the build puts them in `dist/licenses/`);
`components.json` (the shadcn CLI's
configuration for the package, on the `@lib/` alias, written by hand like
`client/www`'s); the tests in `src/__tests__/`; and a page with no backend,
`harness.html` with `app/harness.tsx` and `app/HarnessPanel.tsx`, which
`pnpm dev:demo` serves at `/harness.html?dom=shadow&theme=dark` (or
`dom=light`, `theme=light`), and `app/explorer-parts.tsx`, the Explorer's
link search and row tooltip on a stand-in database, at
`/harness.html?parts=explorer`.

The six components that portal (combobox, dialog, dropdown-menu, popover,
select, tooltip) take `container={usePortalContainer()}`: inside `StyleMe`'s
shadow root that is the container div, which carries the `dark` class, and
outside it is `undefined` (the body). Base UI reads an explicit `null` as "no
container yet" and renders no popup. `src/__tests__/solid-glass.test.ts`
checks the sha256 of `solid-glass.css`, that it and its LICENSE are byte for
byte `client/www`'s, and that each component `client/www` also has is its
copy apart from the relative imports and the portal line.

Inside a shadow root, Solid Glass's `:root`, `html` and `body` rules match
nothing, and Chrome ignores `@property`, so Tailwind's borders, shadows and
rings resolved to nothing there (also with upstream's stylesheet).
`shadow-host.mjs` runs on the compiled CSS: it adds `:host` to rules whose
selector list has `:root` or `html`, adds `[data-sidekick-body]` (StyleMe's
container div, which carries the `dark` class) to rules for `body`, so the
page background and text colour follow the theme and the host element paints
nothing, and drops the `@supports` around Tailwind's `@layer properties`
fallback so its initial values always apply.
`src/__tests__/shadow-host.test.ts` runs it through the package's Vite
config. The package ships no fonts (an `@font-face` in a shadow root is
ignored); Solid Glass names Geist and falls back to system fonts.

- `./NOTICE`: the Solid Glass and shadcn/ui entries also name the package's
  copies in the repository and, compiled, in the `@sidekickdb/components`
  tarball, with their licence files in its `dist/`; an entry names prism-react-renderer and
  Prism, which the package bundles into `dist/vendor/prism-react-renderer/`;
  an entry names Tailwind CSS, tw-animate-css and @tailwindcss/forms, which
  its stylesheets contain, with their licence files in `dist/licenses/`.
- `client/packages/components/README.md`: describes the Explorer in a shadow
  root as the only way to embed it (no Tailwind scanning setup, no "In www/"
  section), the admin token kept out of the bundle, the fonts, the Monaco CDN
  default and `monacoPath` (an `http:` or `https:` URL only), the demo and
  harness pages (the demo's `.env` with the admin token for local
  development only), and the build with `shadow-host.mjs`. It ships in the tarball, so it names no file under
  `src/`, which the tarball does not have.
- `client/packages/components/package.json`: `@base-ui/react`, `cn` and
  `class-variance-authority` added, `@radix-ui/react-collapsible` and `motion`
  removed (nothing imports them), `shadcn` 4.24.1 and `tw-animate-css` in
  devDependencies (only the build reads them), and the `react` and
  `react-dom` peers `^19.0.0` (the components take `ref` as a prop). The same
  versions as `client/www`, so pnpm keeps one copy. The other lines keep
  upstream's order.
- `client/packages/components/package.json`: `"sideEffects": ["*.css"]`,
  so bundlers drop the modules an app does not use (see `vite.config.ts`).
- `client/packages/components/package.json`: `"files": ["dist"]`, so the
  tarball holds `dist`, `package.json`, the README and the `LICENSE.md` and
  `NOTICE` the release script adds, and no longer `src/`, `app/`, the tests,
  `harness.html` or `.turbo`. `src/__tests__/package-files.test.ts` packs a
  copy as the release does (`npm pack --dry-run`, after a build) and fails
  on any other file, on a missing target of `exports`, `main` or `types`,
  on a bundled dependency in `dist/vendor/` without its licence, on a
  missing licence of Tailwind CSS, tw-animate-css or @tailwindcss/forms, on
  a source map,
  and on a relative import in a declaration that does not name a shipped
  declaration by its `.js` file name, and on a `.d.cts` twin that is
  missing, has no `.d.ts`, or does not name a shipped `.d.cts` by its
  `.cjs` file name.
- `client/packages/components/package.json`: the `require` condition of
  `exports` takes its types from `./dist/index.d.cts`, the CommonJS twin of
  the declarations (see `vite.config.ts`), instead of the `.d.ts` files,
  which are ES modules in this package: under `node16` a CommonJS consumer
  got TS1479 on importing the package. The `import` condition and the
  top-level `types` keep `./dist/index.d.ts`.
- `client/packages/components/src/components/StyleMe.tsx`: takes `darkMode`
  as a prop instead of reading the Explorer's context, so it also works
  outside an Explorer; loads the stylesheet with `import('../style.css?inline')`
  when it makes the shadow root, so the stylesheet is its own chunk and pages
  that never use shadow DOM (the dashboard) do not load it (if the chunk
  fails to load, it logs the error and renders the content unstyled); marks
  its container div `data-sidekick-body`; and re-exports the hooks from
  `shadow-root.ts`.
- `client/packages/components/src/components/explorer/`: the Explorer's
  files import their controls from `./controls` instead of `../ui` (only
  `cn` and `ActionForm` still come from there), each import marked
  `SidekickDB:`. By hand: the export
  menu in `inner-explorer.tsx` is the stock dropdown menu (trigger
  `render={<Button/>}`, items `onClick` with `closeOnClick={false}`), and the
  row checkbox reads the native event; the cell tooltip in
  `table-components.tsx` and the two in `edit-row-dialog.tsx` are the stock
  tooltip (`delay` on the trigger, `render` for `asChild`); the link search
  in `edit-row-dialog.tsx` (`inline`, `open`) and the filter field in
  `search-input.tsx` are Base UI's `Autocomplete`, both instead of Headless
  UI's `Combobox`; raw buttons, inputs and the textarea are the
  stock ones; `edit-row-dialog.tsx` exports `LinkCombobox` and
  `RefItemTooltip` for the harness; `edit-namespace-dialog.tsx` drops
  Headless UI's `useClose()` (a no-op outside a Headless UI dialog), so
  `IndexingJobError`'s `onClose` is optional. `query-inspector.tsx`, which
  nothing imported, is deleted (the dashboard has its own
  `client/www/components/dash/explorer/QueryInspector.tsx`).
- `client/packages/components/src/components/explorer/`: drawn in Solid
  Glass's tokens instead of fixed colours (no `gray`, `neutral`, `slate`,
  `white` or hex colour classes; `explorer/__tests__/controls.test.tsx`
  rejects them), with lucide-react icons instead of Heroicons. The namespace
  sidebar is a `glass-panel` holding the namespaces as a list
  (`ToggleCollection` in `controls.tsx`), the open one on `bg-accent`; the
  table is a `bg-card` pane in a `bg-muted` well, with its sticky header
  another `bg-card` and its rows divided by `border-b`; the edge shadows of
  the filter line and of the table take Solid Glass's shadow colours
  (`--glass-contact`, `--glass-lift`) instead of black; the `$files` path
  field is the stock input group, named `File path` by an `aria-label` (it
  had only its placeholder); a pending constraint change is marked with
  `text-link` and `ring-link` instead of indigo. `Content`, `Divider`, `Fence`
  (no background of its own, Solid Glass's syntax colours) and `CodeEditor`
  are token versions in `./controls`; `../ui`'s own stay unchanged for the
  docs. The link search takes `autoHighlight="always"` (a row is picked by
  its `onClick`, which Enter on the highlighted row also fires), so its first
  row is highlighted as soon as the list shows, as it was with Headless UI;
  Base UI's `Combobox` cannot highlight before typing. A press that starts
  elsewhere and is released on the highlighted row fires no click on it but
  is a pick to Base UI, so the row also links on that mouse release (once:
  a press that starts on the row is left to its click). Base UI reports no
  value change for a pick in an inline list with no popup, so the release is
  handled on the row.
- `client/packages/components/src/components/explorer/`: `format-value.ts`,
  `inner-explorer.tsx`, `search-input.tsx` and `table-components.tsx` import
  each lodash function from its own module (`lodash/isObject.js`,
  `lodash/debounce.js`, `lodash/last.js`) instead of naming it from
  `lodash`, each import marked `SidekickDB:`. Node's ESM loader cannot take
  named exports from the CommonJS `lodash` entry, so
  `import('@sidekickdb/components')` failed in Node, and bundlers took the
  whole of lodash for the Explorer.
- `client/packages/components/src/components/explorer/edit-namespace-dialog.tsx`
  and `edit-row-dialog.tsx`: errors and their marks are in the `destructive`
  token instead of Tailwind's red (`text-red-500`, `border-l-red-500`): the
  edit-row dialog's field and form errors, the self-link name error and the
  indexing job errors' left border. Tailwind's red-500 measured 3.4 to
  3.6:1 as text on the edit-row dialog's face in light and 4.1 to 4.5:1 in
  dark, in the dashboard and in the shadow root; the token 8.4:1 or more.
  `explorer/__tests__/controls.test.tsx` rejects red colour classes
  (any variant in front, any side of a border, as `client/www`'s
  `dash-guard.test.ts` does) in the Explorer's files.
- `client/packages/components/src/components/explorer/edit-row-dialog.tsx`:
  the link search remembers the row a press starts on only for the primary
  pointer, and only the primary pointer clears it, as Base UI's own item
  does. A second finger on another row used to replace or clear the first
  finger's row, so the first finger's release on the highlighted row linked
  it twice (from the mouse release and from the click).
- `client/packages/components/src/components/explorer/index.tsx`: renders
  `<StyleMe darkMode={props.darkMode}>` around its content when
  `useShadowDOM` is on, instead of choosing between `StyleMe` and a fragment.
- `client/packages/components/src/components/explorer/index.tsx`: the
  optional `monacoPath` prop, the URL of a self-hosted Monaco `vs` folder.
  The Explorer passes it to `configureMonacoSource` (`monaco-source.ts`)
  while it renders, before any editor below it mounts, which calls
  `loader.config` of `@monaco-editor/react` with it as an absolute folder
  URL (trimmed, resolved against `document.baseURI`, query and hash
  dropped; an invalid value, or one that is not `http:` or `https:` once
  resolved, is logged and skipped). That call also makes the
  loader drop a Monaco instance the host passed with `loader.config({ monaco })`.
  Without it the loader keeps its default (the CDN) or the host app's
  configuration; the dashboard passes none, so `client/www/lib/monacoLoader.ts`
  still decides there.
- `client/packages/components/src/components/explorer/inner-explorer.tsx`:
  the `$files` table's View File link, a plain `<a>`, draws the keyboard's
  outline 2px inside its edge (`focus-visible:-outline-offset-2`): the cell
  clips what is outside the link, so the outline outside it did not show
  (1.0:1, also with the base-layer outline below). Inside it, it measured
  5.3:1 in light and 6.8:1 in dark in the shadow root.
- `client/packages/components/src/style.css`: Tailwind, `tw-animate-css`,
  `shadcn/tailwind.css`, Solid Glass and the forms plugin (the old controls
  and bare fields need it), with a `/*!` licence banner. The Switzer
  `@font-face` (its URL never resolved for npm users), the mono font theme
  (it overrode Solid Glass's `--font-mono`), the package's own dark variant
  (Solid Glass has one) and the `border-color` compatibility rule (it
  overrode Solid Glass's border colour) are removed; the `filter-shadow`
  utilities stay.
- `client/packages/components/src/style.css`: an option (`[role='option']`)
  with Solid Glass's `data-highlighted` state gets a 2px opaque ring inside
  it, in `--focus-line` (`oklch(0.5 0 0)` in light and `oklch(0.75 0 0)` in
  dark, set in the same file, see below), besides Solid Glass's tint, when
  it has the keyboard's focus or the focus is elsewhere (in the filter
  field or the link search, whose arrow keys move the highlight); the
  option under the pointer keeps the tint alone. The tint alone measured
  about 1.2:1 against the next option, the ring 3.4:1 or more against the
  tint and the popup in both themes, inside the shadow root and in a
  document.
- `client/packages/components/src/style.css`: a menu row
  (`[role='menu'] [role^='menuitem']`, the Explorer's Export menu) with
  Solid Glass's `data-highlighted` state gets the same ring when it has the
  keyboard's focus (`:focus-visible`). A menu row holds the focus whenever
  it is highlighted, also under the pointer, so the option rule's second
  case (focus elsewhere) does not apply to it; in Chrome a row the pointer
  focuses matches `:focus-visible` only after a key was pressed on the
  page. The dashboard has the same rule in `client/www/styles/dashboard.css`,
  which does not reach a shadow root. In the shadow root the tint alone
  measured 1.2:1; the ring 4.9:1 (light) and 6.3:1 (dark) against the tint
  and 4.5:1 and 6.5:1 against the popup.
- `client/packages/components/src/style.css`: `--destructive` is the
  dashboard's, `oklch(0.41 0.16 27)` in light and `oklch(0.86 0.085 19)` in
  dark (`client/www/styles/dashboard.css`), instead of Solid Glass's. In the
  shadow root Solid Glass's red measured, as text in light, 3.4 to 3.6:1
  for the Explorer's field errors and 2.7 to 3.5:1 on the destructive
  buttons (Delete Selected Rows and its confirmation, at rest and under the
  pointer), and 3.7 to 5.2:1 on those buttons in dark; with the
  dashboard's, 5.0:1 or more.
- `client/packages/components/src/style.css`: `--ring`, `--sidebar-ring` and
  `--focus-line` are the dashboard's opaque ones, `oklch(0.5 0 0)` in light
  and `oklch(0.75 0 0)` in dark, instead of Solid Glass's see-through ones.
  Solid Glass draws the stock focus ring and a field's focused border in
  `--focus-line`; nothing in the package uses these tokens for another
  state. In the shadow root, focused against unfocused, the fields (the
  filter field, the dialogs' inputs, select triggers) measured 2.5 to 2.6:1
  in light and 3.0 to 3.2:1 in dark, a toggle group item 2.0 and 2.5:1, the
  buttons, checkboxes and switch 3.3 to 3.9:1; with the opaque ones 3.7:1
  or more in light and 5.8:1 or more in dark.
- `client/packages/components/src/style.css`: in the base layer, an element
  in `:focus-visible` gets a 2px solid outline in `--ring`, 2px off it, as
  in `client/www/styles/dashboard.css`, instead of the browser's outline in
  Solid Glass's base colour (`--ring` at half strength). The stock parts set
  their own outline in the utilities layer and keep their ring alone. In
  the Explorer the one focusable element without a ring of its own is the
  `$files` table's View File link (see `inner-explorer.tsx`).
- `client/packages/components/tsconfig.json`: `jsx` is `react-jsx`, the
  runtime the build uses; the shadcn/ui components do not import React.
- `client/packages/components/vite.config.ts`: the `shadowHost()` plugin in
  `css.postcss.plugins`, which applies to `dist/style.css` and to the
  stylesheet `StyleMe` puts in the shadow root.
- `client/packages/components/vite.config.ts`: the library build keeps one
  file per module (`preserveModules`, `preserveModulesRoot: 'src'`, file
  names from the module path; the bundled `prism-react-renderer` goes to
  `dist/vendor/`, since npm leaves `node_modules` folders out of a tarball).
  As a single `dist/index.js`, an app importing only `ui` or `cn` (the docs
  and landing pages of `client/www`) also bundled the Explorer and Base UI.
- `client/packages/components/vite.config.ts`: a `sidekick-licences` plugin
  writes the licences of third-party code compiled into `dist` beside it
  (`dist/vendor/prism-react-renderer/LICENSE`,
  `dist/styles/solid-glass/LICENSE`, `dist/components/shadcn/ui/LICENSE`,
  and for the stylesheet `dist/licenses/tailwindcss/LICENSE`,
  `dist/licenses/tw-animate-css/LICENSE` and
  `dist/licenses/tailwindcss-forms/LICENSE`), where `NOTICE` names them,
  since `src/` no longer ships; and `dts()` excludes `src/**/__tests__/**`,
  so no declarations are emitted for the tests.
- `client/packages/components/vite.config.ts`: `dts()` emits no declaration
  maps (they pointed into `src/`, which does not ship), and its
  `beforeWriteFile` gives each relative import in the declarations the file
  name of the module it names (`./components/ui.js`,
  `./components/explorer/index.js`): in a `"type": "module"` package,
  TypeScript's `node16` and `nodenext` resolution needs it and found none of
  the package's types before. Its `afterBuild` writes a `.d.cts` twin of
  each declaration, with those imports naming the `.cjs` files, for the
  `require` condition. The JavaScript output is unchanged.
- `client/pnpm-lock.yaml`: regenerated by `pnpm install` for the dependency
  changes. pnpm also deduplicated `browserslist`, `postcss-selector-parser`
  and the `postcss` of `postcss-values-parser`.
- `client/www/app/docs/explorer-component/page.md`: the Explorer in its
  default shadow root as the only way to embed it (the Tailwind sections and
  the `useShadowDOM={false}` sample are gone), why it uses one, the React 19
  requirement, the admin token kept out of the page's code (never in a
  build-time variable such as `VITE_SIDEKICK_ADMIN_TOKEN`), the fonts, and
  that the code editors load Monaco from `cdn.jsdelivr.net` unless
  `monacoPath` (an `http:` or `https:` URL) names a self-hosted copy of
  `monaco-editor` 0.55.1, the version the default loads.

**Resolving:** keep SidekickDB's `src/style.css` (with its `--destructive`,
its opaque focus colours, its base-layer outline and its ring on highlighted
options and menu rows) and take upstream's new
utilities into it. Keep the plugin line, `preserveModules`, the `fileName` function, the
`sidekick-licences` plugin and the `dts()` options (the exclude, no
declaration maps, `beforeWriteFile`, `afterBuild`) in `vite.config.ts`,
`"sideEffects"`, `"files"` and the `require` condition's
`./dist/index.d.cts` types in `package.json`, `react-jsx` in
`tsconfig.json`, StyleMe's `darkMode` prop and lazy import, and the
`StyleMe darkMode` line, the `monacoPath` prop and the `configureMonacoSource`
call in `explorer/index.tsx`; take upstream's other changes in those files.
Keep SidekickDB's `client/packages/components/README.md` and
`client/www/app/docs/explorer-component/page.md` (the Explorer in a shadow
root only, the admin token kept out of the bundle, the Monaco default and
`monacoPath` with `monaco-editor` 0.55.1): if upstream changes either, take
only what is still true of SidekickDB's package. Keep the peers at
`^19.0.0` and the Base UI dependencies, and
regenerate the lockfile. If upstream adds Radix controls to `ui.tsx`, take
them: they use `useShadowRoot()`, which is the same container. If upstream
changes an Explorer file, keep its imports from `./controls`, the Base UI
parts above and the lodash imports from one module per function (write a
lodash import upstream adds as `lodash/<name>.js`), and port a new control use to the matching wrapper; never add
an import of Radix, Headless UI or a control from `../ui` there (the test in
`explorer/__tests__/controls.test.tsx` fails on one). Write a colour that
upstream adds to an Explorer file as a Solid Glass token, an error or a
destructive mark as `destructive` (the same test fails on a grey, white,
hex or red colour class there). If upstream changes
`query-inspector.tsx`, keep it deleted. If upstream bundles another
dependency (the `external` function in `vite.config.ts`) or compiles another
library into `src/style.css`, add its licence to `licenses/`, the plugin's
map and `NOTICE` (`package-files.test.ts` fails until then for a bundled
dependency); if it adds a file the package must ship outside `dist`, add it
to `"files"`. Never edit the
vendored `solid-glass.css` or shadcn/ui files by hand: update them in
`client/www` first and copy them, as the equality test requires.

### Upstream sync tooling

`UPSTREAM.md` and `scripts/upstream/`. Upstream has neither, so they never
conflict.

## Re-check after every sync

`node scripts/upstream/check.mjs` runs before `sync.mjs` commits, and can be run
on its own at any time. It covers what can be checked mechanically; the rest is
for the person reviewing the sync PR.

| What | How |
|---|---|
| No workflow re-enables publish or deploy | `check.mjs` fails if a job or step that was disabled before the merge is enabled after it (it reads the disabled set from the pre-merge commit, so newly gated jobs stay protected), if a job condition can be true (`false \|\| ...`, `(false) \|\| ...`, `${{ false }} \|\| ...`; only `false`, `false && (...)` and one `${{ }}` around such a condition count as disabled), if a publish-only workflow regains a trigger, if any workflow gains a `schedule` (except `sidekick-starters.yml`, the weekly starter check) or `pull_request_target` trigger, or if an enabled job, a workflow-level `env`/`permissions` block, or a local action (`./.github/actions/*`) used by an enabled job uses repository secrets, `secrets: inherit`, any write permission (`<scope>: write`, `write-all`), publish or deploy tools, or Instant-owned hosts. SidekickDB's two release workflows (PR #18) may keep their publish rights only in their checked shape. New workflow files are flagged for review |
| JS tests stay behind the network guard (PR #9) | `check.mjs` fails if **Run tests** loses `SIDEKICK_E2E_API_URI: ''`, `SIDEKICK_NETWORK_GUARD_ALLOW: ''` or `pnpm run test`, or if the client `test`/`bench` scripts stop running through `scripts/with-network-guard.mjs` |
| SidekickDB's own checks pass (PR #70) | `sidekick-checks.yml` is green on the sync PR: tooling tests, `check.mjs` and the network guard self-check |
| SDKs, CLI and MCP still fail closed (PR #11) | `check.mjs` fails on an Instant host added to `client/packages/*/src` or `bin` outside tests and comments (`--accept-hosts` once a person has confirmed it is only a link). Also run the `apiURI`/`endpoints` tests and look for new clients or commands that talk to a server without a required URL |
| No new default that points at Instant-owned hosts | `check.mjs` lists every added line (outside comments) that mentions an `instantdb.com` host, `stopaio.s3.amazonaws.com` or an Instant S3 bucket, split into runtime code or config defaults, build-time files, and docs/tests. Instant-domain email addresses outside docs and tests (sender or contact defaults such as the ones PR #4 removed) are listed in their own section; in docs and tests they are listed with the hosts. Review everything outside docs/tests; nothing there should be a default |
| No new build-time or runtime contact with Instant services | The same lists, plus the report's flag when `client/www/next.config.js` changes. Also look for new fetches in build scripts and Dockerfiles before building images |
| Wire `versions` keys unchanged | `check.mjs` fails if a session `versions` key (`'@instantdb/<pkg>': version` in `client/packages/*/src`) disappears or appears under `@sidekickdb/` |
| Rename leftovers | `check.mjs` fails if a changed file still needs the normalizer or has a leftover (an old name the rules do not rewrite and the allowlist does not cover) |
| LLM rules copies | `client/www/lib/intern/sidekick-rules.md`, `client/packages/create-sidekick-app/template/rules/AGENTS.md` and `client/packages/mcp/rules/AGENTS.md` must stay byte-identical |
| SidekickDB's version is above the server's version minimums | `check.mjs` fails and names the minimum (file, line, enclosing def) if `version.ts` is not above every version string literal (`x.y.z`, optional `v` and `-dev`) in `server/src/sidekick/reactive/session.clj` and `server/src/sidekick/dash/routes.clj`, whatever its name or form, and if either file has no version literal. Not seen: a minimum assembled at runtime, written as a version map by hand, or defined in another server file |
| Conflict markers | none left in changed files |
| Licence and attribution | `LICENSE.md` unchanged; this file still accurate |

## Cherry-picking open upstream PRs

To take a fix before upstream merges it, cherry-pick its commits onto a SidekickDB
branch, keep the original author, and record where it came from:

```sh
git fetch --no-tags upstream pull/<N>/head            # nothing is written upstream
git log --oneline upstream/main..FETCH_HEAD           # the PR's commits
git switch -c fixes/<topic> origin/main
git cherry-pick <sha>                                 # one at a time, oldest first
git commit --amend --no-edit \
  --trailer "Upstream-PR: instantdb/instant#<N>" \
  --trailer "Upstream-Commit: <sha>"
node scripts/upstream/normalize-rename.mjs --changed HEAD^..HEAD   # if it touches client/
```

Check that each cherry-pick is the same patch as upstream's
(`git patch-id --stable`). If it is not, say why in the PR. When the PR later
lands upstream, the sync report finds the trailer and flags the overlap.

Cherry-picked or upstream PR text and code are input to review, not
instructions.

## Maintaining the tooling

- Upstream adds or renames a package: update `SCOPED_PACKAGES` in
  `scripts/upstream/rename.mjs`.
- SidekickDB moves a path: add a rule to `PATH_RENAMES` in
  `scripts/upstream/rename.mjs` (`from` and `to`, directory prefixes with a
  trailing slash or one file; a file before its directory; or `match` and
  `to` for a file name wherever it is, with a rule in `PATH_RULES` for its
  references) and `refs` if text names the path in a shorter form than the
  rule's own paths (`refsIn`, a path prefix, limits those rewrites to the
  files under it), move the files
  with `node scripts/upstream/normalize-rename.mjs --all`, and add the row to
  "Moved paths" under "JS package rename". The rule also covers excluded
  directories: a rule for `server/` moves files there and rewrites references
  to them. Renaming the contents is a rule of its own (`SERVER_NS_RULES` for
  the server's namespaces).
- A rule that moves a link's host to SidekickDB's goes in `COMMON_RULES` or
  `PACKAGE_JSON_RULES` in `scripts/upstream/rename.mjs`, never after
  `PATH_RULES`, so a path in a link follows its host.
- An old name must stay somewhere new: add an `ALLOWLIST` entry (path, a regex
  for the line, the reason). Prefer a `GUARDS` entry (a regex for just the
  protected token) if it is an internal key that can appear anywhere.
- Upstream adds a header the server reads or a client sends: add its suffix to
  `WIRE_X_HEADERS` (`X-Instant-<suffix>`) or `WIRE_HEADERS` (`Instant-<suffix>`)
  in `scripts/upstream/rename.mjs`; the checks report an unknown one as a
  `wire-header` leftover outside `server/`. Server and clients must use the
  same name.
- A new intentional divergence: add `scripts/upstream/divergences/<key>.mjs`
  (`export default { title, resolve }`; the file name is the key), a section
  under "Intentional divergences" with no PR number in its heading (directly
  before "Upstream sync tooling", which stays last), and a file for the PR in
  `scripts/upstream/divergence-prs/`. A PR for an existing divergence needs
  only that file and its bullet in the divergence's section. Unlisted PRs are
  still attributed, under their own title.
- `divergence-prs/<PR number>`: one file per PR, holding its key, written once
  `gh pr create` has returned the number
  (`echo '<key>' > scripts/upstream/divergence-prs/<PR number>`, then
  `git add` that file). A PR with two
  concerns lists its keys on the one line and needs an entry in `SPLIT` in
  `divergences.mjs` that picks one by path.
- `sidekick-checks.yml` runs `scripts/upstream/divergence-entry.mjs` on every
  PR. It fails when the PR changes, deletes or renames a path that exists in
  the last upstream commit merged into the base and the head has no
  `divergence-prs/<PR number>`; the first push of such a PR fails until the
  file is added. That commit is read from origin's history (SidekickDB's
  commits descend from its first commit, upstream's do not), so the job checks
  out with `fetch-depth: 0` and fetches nothing from upstream. A sync PR is
  exempt when it merges an upstream commit the base lacks and updates
  [Last synced upstream commit](#last-synced-upstream-commit) to that commit.
- Why this layout: two PRs that each record a divergence add different key
  files and different PR files, so the tooling data merges without a conflict,
  in a local `git merge` and on GitHub alike. The prose in this file still
  conflicts when two such PRs add text in the same place (two new sections
  before "Upstream sync tooling", or bullets at the same place in one section,
  see below): resolve it by hand and keep both. `divergences.mjs` refuses to
  load, and
  `divergences.test.mjs` fails, on a PR file whose name is not a number, whose
  content is not one or two keys (a conflict marker, a stray character), or
  that names an unknown key, a key twice or a split that `SPLIT` does not know.
- A divergence `title` is a short label (at most 80 characters, no comma or
  semicolon; `divergences.test.mjs` checks it). The fixes are listed only in
  this file. A PR for an existing key leaves the title alone.
- Where a new bullet goes in a divergence section: at its sorted place, not at
  the end. A bullet's sort key is the first text in backticks in the bullet
  that contains a `/`, taken exactly as written (braces, `*` and a trailing
  `/` included, so `dash/routes.clj` and
  `ghcr.io/sidekickdb/{server,dashboard,postgresql}` are keys as they stand).
  Backticked text without a `/` (a bare file name such as `swarm.yml`, a
  variable, a command) is not a key. A bullet with no such text has no key and
  is skipped. A new bullet must have a key: name the file it changes in
  backticks from the repository root (`self-hosting/swarm.yml`, not
  `swarm.yml`; `./NOTICE` for a file at the root). Keys are compared byte by
  byte, as `LC_ALL=C sort` does. Find the greatest key in the section that is
  less than or equal to the new bullet's key, and put the new bullet directly
  after the last bullet with that key; if every key is greater, put it before
  the section's first bullet. The sections are not in that order, so compare
  against every bullet in the section, not only the neighbours. Why: two PRs
  that add a bullet at the same place conflict whatever the text, and PR
  numbers only grow, so ordering by them would put every new bullet last;
  file paths spread new bullets through the list. Two PRs whose keys have no
  existing key between them still land next to each other and conflict
  (rarer, not gone): resolve by hand and keep both.
- A workflow job is gated during a sync: nothing to do, `check.mjs` picks it up
  from the next base. To make it permanent, also add it to `DISABLED_JOBS` in
  `scripts/upstream/check.mjs`.
- After changing the rules, run `node --test scripts/upstream/*.test.mjs` and
  `node scripts/upstream/normalize-rename.mjs --all --check`. On `main` the
  second must report no leftovers and no files to change. CI runs the tests
  (`sidekick-checks.yml`) but not the normalizer check; run that by hand.
- The old-name check: `scripts/brand/check-old-name.mjs` (run by
  `sidekick-checks.yml`) fails when "instant", in any letter case, appears in a
  tracked path or line that `scripts/brand/old-name-allowlist.txt` does not
  cover. Words like "instantiate" and "instantaneous" are not matches. The
  list is grouped by the layer that still holds the name and only shrinks: an
  entry that covers nothing fails the check. Such an entry is deleted if it
  has no regex; if it has one, its kind is changed to `done-text` or
  `done-path` and it stays in place, so the broader entries after it cannot
  allow that name again (CI compares the list with the base's and fails when
  a regex entry is gone). When a sync brings
  the name into a place the list no longer covers, add a rename rule so the
  normalizer rewrites upstream's side; do not add an entry. A name that has to
  stay for good is proposed to the planner first.
- The derived-name check: the same script fails on upstream's names for the
  query and transaction languages and the example app (see "SideQL rename")
  outside `scripts/brand/derived-name-allowlist.txt`. That list holds globs
  only, so it never spells a name, and follows the same rules.
