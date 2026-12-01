#!/usr/bin/env bash
# Builds an image in the background in one workflow step and waits for it in
# a later one (.github/workflows/sidekick-self-hosted-bench.yml).
#
#   background-build.sh start <dir> <image> <dockerfile> <context>
#   background-build.sh wait <dir>
#
# start runs `docker buildx build` in the background, its output in
# <dir>/log, and returns once BuildKit has read the build context (so later
# steps may write into it) or the build has already ended with status 0 (the
# wait step then reports it). It fails with the log when the build ended
# otherwise before reading its context, or when neither happened within
# BG_CONTEXT_SECONDS (default 120). Files of an earlier build in <dir> are
# removed first.
#
# wait returns the build's exit status and always prints its log first. It
# fails at once when the build process is gone without a status (killed), and
# after BG_WAIT_SECONDS (default 1200) if the build still runs.
set -euo pipefail

cmd=${1:?usage: background-build.sh start|wait <dir> ...}
dir=${2:?missing <dir>}

elapsed() { echo $(($(date +%s) - $(cat "$dir/start"))); }

show_log() {
  echo "--- build log"
  cat "$dir/log" 2>/dev/null || echo "(no log)"
  echo "--- end of build log"
}

# The build's status file exists, or its process is gone.
finished() { [ -f "$dir/exit" ] || ! kill -0 "$(cat "$dir/pid")" 2>/dev/null; }

case "$cmd" in
  start)
    image=${3:?missing <image>}
    dockerfile=${4:?missing <dockerfile>}
    context=${5:?missing <context>}
    mkdir -p "$dir"
    rm -f "$dir/exit" "$dir/exit.tmp" "$dir/pid" "$dir/log"
    : > "$dir/log"
    date +%s > "$dir/start"
    (
      set +e
      trap 'echo $? > "$dir/exit.tmp" && mv "$dir/exit.tmp" "$dir/exit"' EXIT
      docker buildx build --progress=plain --load --provenance=false \
        -t "$image" -f "$dockerfile" "$context"
    ) < /dev/null >> "$dir/log" 2>&1 &
    echo $! > "$dir/pid"
    for _ in $(seq "${BG_CONTEXT_SECONDS:-120}"); do
      # Whether the build had ended is taken before the log is read: a
      # context line written before the end is then in what is read.
      ended=false
      if finished; then ended=true; fi
      # BuildKit numbers its steps: "#<n> DONE" of the step
      # "#<n> [internal] load build context".
      n=$(sed -nE 's/^#([0-9]+) \[internal\] load build context.*/\1/p' "$dir/log" | head -n1)
      if [ -n "$n" ] && grep -qE "^#$n (DONE|CACHED)" "$dir/log"; then
        echo "Build context read after $(elapsed) s; the build goes on in the background"
        exit 0
      fi
      if $ended; then
        if [ "$(cat "$dir/exit" 2>/dev/null)" = 0 ]; then
          echo "Build already ended with status 0 after $(elapsed) s"
          exit 0
        fi
        show_log
        echo "::error::the build of $image ended before it read its context"
        exit 1
      fi
      sleep 1
    done
    show_log
    echo "::error::the build of $image did not read its context within ${BG_CONTEXT_SECONDS:-120} s"
    exit 1
    ;;
  wait)
    limit=${BG_WAIT_SECONDS:-1200}
    while ! finished && [ "$(elapsed)" -lt "$limit" ]; do sleep 1; done
    show_log
    if [ -f "$dir/exit" ]; then
      status=$(cat "$dir/exit")
      echo "Build ended with status $status after $(elapsed) s, next to the steps before"
      exit "$status"
    fi
    if finished; then
      echo "::error::the build process is gone without a status (killed?)"
    else
      echo "::error::the build still runs after $limit s"
    fi
    exit 1
    ;;
  *)
    echo "usage: background-build.sh start|wait <dir> ..." >&2
    exit 2
    ;;
esac
