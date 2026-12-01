---
name: land-change
description: The SidekickDB pattern for getting a change onto main - branch, checks, pull request, CI, independent review, merge commit. Use whenever a card needs a code, docs, workflow or config change in this repository.
---

# Landing a change

One card, one branch, one pull request.

## 1. Branch

Each implementer works on its own branch in its own worktree, so cards in
progress at the same time do not share a checkout:

```sh
git fetch origin
git worktree add .claude/worktrees/<short-name> -b <area>/<short-name> origin/main
cd .claude/worktrees/<short-name>
```

Or start one with `EnterWorktree` (it uses the same folder) and create the
branch inside it: `git switch -c <area>/<short-name> origin/main`. After the
merge, remove the worktree (`git worktree remove .claude/worktrees/<short-name>`
from the main checkout, or `ExitWorktree`) and delete the local branch.

Never commit to `main`.

## 2. Change

- Smallest change that does the card. No drive-by cleanups; new findings become
  proposals to the `planner` agent, which decides whether they are cards.
- Inherited (upstream) files: keep the edit small and mark it with a
  `SidekickDB:` comment saying why, where the format allows comments.
- An intentional difference from upstream is recorded in two places:
  `UPSTREAM.md` under "Intentional divergences" (with how to resolve it at the
  next sync) and `scripts/upstream/divergences/<key>.mjs` (title and hint; a
  pull request for an existing divergence skips this), with the pull request
  number as a file of its own, `scripts/upstream/divergence-prs/<number>`,
  holding the key. Write that file only after `gh pr create` has returned the
  number; never guess the next number. CI (`sidekick-checks.yml`) fails a pull
  request that changes an inherited file (one that exists in the last merged
  upstream commit) until that file is on the branch, so the first push of such
  a pull request fails: that is expected. The log prints the commands to add
  it; `node scripts/upstream/divergence-entry.mjs --pr <number>` runs the same
  check locally. Upstream syncs are exempt. No PR
  number goes into an `UPSTREAM.md` heading. Details: "Maintaining the
  tooling" in `UPSTREAM.md`.
- Adding a fix to an existing divergence key: do not edit its `title`, and
  insert the `UPSTREAM.md` bullet at its sorted place in that key's section,
  not at the end. The sort key is the first backticked text in the bullet
  that contains a `/`, so name the changed file from the repository root;
  the bullet goes after the last bullet with the greatest key not above its
  own (exact rule: "Maintaining the tooling" in `UPSTREAM.md`). Two pull
  requests whose bullets still land next to each other conflict: merge by
  hand, keep both.
- New workflow file: name it `sidekick-*.yml`, pin actions to full commit SHAs
  (verify each SHA exists; dereference annotated tags), and add it to
  `KNOWN_WORKFLOWS` in `scripts/upstream/check.mjs`.

## 3. Check locally

```sh
node scripts/upstream/check.mjs          # no publishing job enabled, no Instant-owned host added
node --test scripts/upstream/*.test.mjs  # if scripts/upstream changed
```

For client changes:

```sh
(cd client && pnpm install && pnpm build-packages)     # packages read each other's types from dist/
(cd client/packages/<pkg> && pnpm exec tsc --noEmit)   # or the package's own `check` / `typecheck` script
(cd client && pnpm run check-format)
```

`pnpm build-packages` is fine. Do not run the full `pnpm build`: it also builds
the dashboard and disturbs a running dev server.

For server (Clojure) changes, run the server tests before a push; CI runs them
again:

```sh
scripts/server-tests.sh                       # whole suite, in containers as clojure.yml does
scripts/server-tests.sh -n sidekick.foo-test  # one namespace while working
```

There is no JVM on the maintainer's machine, so the script needs only Docker.
Exit 3 means everything passed except a namespace it had to leave out (no
public DNS-over-HTTPS on this network): not a full pass, CI decides that part.
Run one job at a time. By default the test container gets at most half the
machine's cores (at least 2, within Docker's CPU count) and Postgres half of
that; `--cpus N` changes the
cap and `--cpus max` lifts it.
`scripts/server-tests.sh --help` has the options and the timings.

Compose files are rendered in CI (`sidekick-self-hosting-check.yml`); Compose
versions differ, so do not trust a local render alone.

Heavy jobs are `scripts/server-tests.sh`, the e2e suites, a docs dev-server
crawl, Docker image builds, `pnpm install`, `pnpm build-packages` and a full
test run. Run them one at a time, under `nice -n 19`, and never a Docker job
and a dev server together. When several agents share the machine, the
orchestrating session sets a shared limit: at most two heavy jobs and one
Docker job across all agents, each taken by creating a lock directory with
`mkdir` before the job and removed right after it.

## 4. Pull request

Commit and push only when asked.

```sh
git push -u origin <branch>
gh pr create -R SidekickDB/sidekick --base main --title "<type(scope): summary>" --body-file <file>
```

Write the description (what, why, how it was checked) to a uniquely named
temporary file with the Write tool and pass it with `--body-file`, also for
`gh pr edit` and `gh pr comment`. Text inside the command can trip the
upstream deny rules in `.claude/settings.json` when it quotes them.

The repository is public: nothing confidential in titles, descriptions, commit
messages or comments. Put the PR link in the card.

## 5. Checks and review

- `gh pr checks <n> -R SidekickDB/sidekick --watch`. Fix red checks; do not
  re-run until green without understanding the failure.
- Get an independent review of the exact head commit from the `reviewer` agent.
  Give it the pull request number and the card's "Done when", not your
  reasoning. A new push needs a new review.

## 6. Merge

Only on the owner's word (the command asks for confirmation), and only as a
merge commit:

```sh
gh pr merge <n> -R SidekickDB/sidekick --merge
```

Never `--squash` or `--rebase`: upstream history and authorship are kept
intact. The branch is deleted automatically. Check the card's "Done when" on
`main`; when it is true, move the card to Done.
