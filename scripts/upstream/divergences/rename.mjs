export default {
  title:
    "JS package rename to the @sidekickdb scope",
  resolve:
    "The sync already re-merged this file with the rename applied to all three sides, so what remains is " +
    "a real edit on both sides: keep both intents, written with SidekickDB names. Never hand-edit " +
    "client/pnpm-lock.yaml; `sync.mjs --continue` regenerates it. A conflict on a moved path " +
    "(PATH_RENAMES) is resolved in the file at the new path; then git rm the old path. " +
    "Old names in client/packages text that CLIENT_TEXT_RULES do not cover are reported by the old-name check: " +
    "add the phrase to CLIENT_PROSE or a rule there. The CLI reads its login token only from envPaths('sidekick'); keep upstream's legacy token reads removed.",
};
