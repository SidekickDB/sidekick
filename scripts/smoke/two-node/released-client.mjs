// The client that writes the data before an upgrade, for run.mjs
// --upgrade-from: @sidekickdb/core built at the commit the released image was
// built from, so the old server talks to a client of its own version. A client
// newer than the released server may speak a wire format the old server does
// not know; the branch's client reads the data after the upgrade.
//
// The commit is the image's org.opencontainers.image.revision label (set by
// .github/workflows/sidekick-release-images.yml). It is fetched from this
// repository only, into a directory of its own, and only client/ (without
// www and sandbox) is checked out.

import path from "node:path";

export const REPOSITORY = "https://github.com/SidekickDB/sidekick.git";
export const REVISION_LABEL = "org.opencontainers.image.revision";

// The commit `image` was built from, from its labels (`docker image inspect`
// .Config.Labels). Throws when there is none: writing with the branch's
// client instead would hide a wire change the old server does not know.
export function releasedRevision(image, labels) {
  const revision = labels?.[REVISION_LABEL];
  if (!revision)
    throw new Error(
      `${image} has no ${REVISION_LABEL} label, so the client of the commit it was built from cannot be built to write the data before the upgrade. Upgrade from an image built by sidekick-release-images.yml, or pass --upgrade-from none (upgrade_from=none in the workflow).`,
    );
  if (!/^[0-9a-f]{40}$/.test(revision))
    throw new Error(
      `${image} has ${REVISION_LABEL}=${JSON.stringify(revision)}, not a full commit SHA`,
    );
  return revision;
}

// The commands that build @sidekickdb/core at `revision` in `dir`, as
// [command, args, cwd]; the same build as the workflow's for the branch.
export function buildSteps(revision, dir) {
  const client = path.join(dir, "client");
  return [
    ["git", ["init", "-q", dir], undefined],
    ["git", ["remote", "add", "origin", REPOSITORY], dir],
    [
      "git",
      ["sparse-checkout", "set", "--no-cone", "/client/*", "!/client/www/", "!/client/sandbox/"],
      dir,
    ],
    ["git", ["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", revision], dir],
    ["git", ["checkout", "-q", "--detach", "FETCH_HEAD"], dir],
    ["pnpm", ["i", "--frozen-lockfile", "--prefer-offline", "--filter", "@sidekickdb/core..."], client],
    [
      "pnpm",
      ["exec", "turbo", "run", "build", "--filter=@sidekickdb/core...", "--no-update-notifier"],
      client,
    ],
  ];
}

// Builds the released client of `image` in `dir` and returns
// { revision, dist }, dist being the core's dist directory for
// SIDEKICK_CORE_DIST. `labels` reads the image's labels, `exec` runs one
// step and throws when it fails, `exists` checks a path.
export function releasedClient(image, dir, { labels, exec, exists }) {
  const revision = releasedRevision(image, labels(image));
  for (const [cmd, argv, cwd] of buildSteps(revision, dir)) {
    try {
      exec(cmd, argv, cwd);
    } catch (e) {
      throw new Error(
        `building @sidekickdb/core at ${revision} (the commit of ${image}) failed at \`${cmd} ${argv.join(" ")}\`: ${String(e.stderr || e.message || e).trim().slice(-2000)}`,
      );
    }
  }
  const dist = path.join(dir, "client/packages/core/dist");
  if (!exists(path.join(dist, "esm/index.js")))
    throw new Error(
      `building @sidekickdb/core at ${revision} (the commit of ${image}) left no ${dist}/esm/index.js`,
    );
  return { revision, dist };
}
