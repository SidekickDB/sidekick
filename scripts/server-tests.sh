#!/bin/sh
# Runs the server (Clojure) tests on this machine the way the clj-check job in
# .github/workflows/clojure.yml does, with only Docker on the host.
#
# Kept in step with clojure.yml by reading it, not by copying it: the Postgres
# service image and its POSTGRES_* variables, the java-version, the "Prepare
# database" step (run as written, minus the two lines that download migrate),
# the migrate version, the environment of the "Run Clojure tests" step and
# NODE_COUNT all come from the workflow of the checkout under test. The script
# stops with an error when it cannot find one of them; update both files
# together. clojure.yml has a comment pointing here.

set -eu

usage() {
  cat <<'EOF'
Usage: scripts/server-tests.sh [options] [--] [test runner options]

Runs the server tests of this checkout's working tree (uncommitted changes
included) in containers, as the clj-check job in .github/workflows/clojure.yml
does: a fresh Postgres from the workflow's service image, the workflow's
"Prepare database" step, clojure -P, compile-java, then clojure -M:test with
the workflow's environment, on the workflow's major Java version. Only Docker
is needed on the host. One run at a time; everything it starts is named
sk-servertests* and removed at the end, also on failure or Ctrl-C, except the
dependency cache volumes sk-servertests-m2 and sk-servertests-gitlibs.

Options:
  --shard N        Run CI's shard N only (NODE_INDEX=N, NODE_COUNT from the
                   workflow).
  --all-shards     Run every shard one after another, each on a fresh
                   database, as CI's matrix does, and add up the totals.
  --timeout MIN    Stop a run (one shard, or the whole suite) after MIN
                   minutes of tests and print the test that was running
                   (default 20, CI's job limit).
  --no-skip        Run sidekick.webhook-sender-test even when public
                   DNS-over-HTTPS is unreachable (it then fails or hangs).
  -h, --help       Show this text.

Test runner options go to clojure -M:test (sidekick.test-core), for example:
  scripts/server-tests.sh -n sidekick.config-test
  scripts/server-tests.sh -v sidekick.config-test/some-test
  scripts/server-tests.sh -r 'sidekick\.db\..*-test$'

Public DNS: sidekick.webhook-sender-test resolves names under nip.io through
the public DNS-over-HTTPS resolvers the server uses by default (Cloudflare and
Google). Before a whole-suite run the script asks those resolvers for
127.0.0.1.nip.io from a container on the test image. When neither answers,
it prints a notice, leaves that namespace out (runner option -r), and exits 3
even if every other test passed, with an INCOMPLETE line at the end. With
your own -n, -r or -v options nothing is left out. Leaving it out also moves
the other tests between shards, so per-shard counts then differ from CI's.

Exit status: 0 all selected tests passed; 1 a test failed or errored (or the
runner exited non-zero); 2 usage or setup error; 3 passed, but
sidekick.webhook-sender-test was left out; 124 a run timed out; 130
interrupted.

Measured on an Apple-silicon laptop (Docker in OrbStack, cache warm, setup
included): whole suite about 3 minutes; --all-shards about 5 minutes; one
small namespace under a minute. The first run also downloads the images and
the dependencies into the cache volumes (about 11 minutes here).

Logs of each run stay in a temporary directory printed at the end.
Environment: SERVER_TESTS_IMAGE overrides the Clojure image (default
clojure:temurin-<java-version>-tools-deps-trixie: the official images have
Temurin, not CI's Corretto, and a newer Clojure CLI; same major Java).
EOF
}

die() { echo "server-tests: $*" >&2; exit 2; }

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WF="$ROOT/.github/workflows/clojure.yml"
[ -f "$WF" ] || die "no $WF"

SHARD=
ALL_SHARDS=
TIMEOUT=
NO_SKIP=
while [ $# -gt 0 ]; do
  case $1 in
    --shard) [ $# -ge 2 ] || die "--shard needs a number"; SHARD=$2; shift 2 ;;
    --all-shards) ALL_SHARDS=1; shift ;;
    --timeout) [ $# -ge 2 ] || die "--timeout needs minutes"; TIMEOUT=$2; shift 2 ;;
    --no-skip) NO_SKIP=1; shift ;;
    -h|--help) usage; exit 0 ;;
    --) shift; break ;;
    *) break ;;
  esac
done
[ -z "$SHARD" ] || [ -z "$ALL_SHARDS" ] || die "--shard and --all-shards exclude each other"
if [ -n "$SHARD" ]; then
  case $SHARD in *[!0-9]*) die "--shard needs a number" ;; esac
fi
if [ -n "$TIMEOUT" ]; then
  case $TIMEOUT in *[!0-9]*|0) die "--timeout needs whole minutes" ;; esac
fi

# --- Read the clj-check job from clojure.yml -------------------------------

JOB=$(awk '/^  clj-check:/ { f = 1; print; next }
           f && /^  [A-Za-z0-9_-]+:/ { exit }
           f' "$WF")
[ -n "$JOB" ] || die "no clj-check job in $WF"

# The service's image and its POSTGRES_* variables.
PG_IMAGE=$(printf '%s\n' "$JOB" | sed -n 's/^ *image: *\([^ ]*\) *$/\1/p' | head -n 1)
[ -n "$PG_IMAGE" ] || die "no service image in clj-check"
PG_ENV=$(printf '%s\n' "$JOB" | sed -n '/^ *services:/,/^ *steps:/s/^ *\(POSTGRES_[A-Z_]*\): *\(.*\)$/\1=\2/p')
[ -n "$PG_ENV" ] || die "no POSTGRES_* variables in clj-check's service"

JAVA=$(printf '%s\n' "$JOB" | sed -n "s/^ *java-version: *['\"]*\([0-9]*\)['\"]* *$/\1/p" | head -n 1)
[ -n "$JAVA" ] || die "no java-version in clj-check"
IMAGE=${SERVER_TESTS_IMAGE:-clojure:temurin-$JAVA-tools-deps-trixie}

NODE_COUNT=$(printf '%s\n' "$JOB" | sed -n 's/^ *NODE_COUNT: *"*\([0-9]*\)"* *$/\1/p')
[ -n "$NODE_COUNT" ] || die "no NODE_COUNT in clj-check"
[ -z "$SHARD" ] || [ "$SHARD" -lt "$NODE_COUNT" ] || die "--shard must be below $NODE_COUNT"

# Prints the lines of one step (from "- name: <name>" to the next step).
step() {
  printf '%s\n' "$JOB" | awk -v name="$1" '
    $0 ~ "^ *- name: " name " *$" { f = 1; next }
    f && /^ *- name:/ { exit }
    f'
}

# Prints a step's env as KEY=VALUE lines (quotes dropped, ${{ }} values left out).
step_env() {
  step "$1" | awk -v q="'" '
    /^ *env: *$/ { match($0, /^ */); e = RLENGTH; f = 1; next }
    f && /^ *#/ { next }
    f && /^ *$/ { next }
    f { match($0, /^ */); if (RLENGTH <= e) exit
        line = substr($0, RLENGTH + 1)
        k = line; sub(/:.*/, "", k)
        v = line; sub(/^[^:]*: */, "", v); sub(/ *$/, "", v)
        if (v ~ /\$\{\{/) next
        c = substr(v, 1, 1)
        if (length(v) >= 2 && (c == "\"" || c == q) && substr(v, length(v)) == c)
          v = substr(v, 2, length(v) - 2)
        print k "=" v }'
}

# Prints a step's run: | block with its indentation removed.
step_run() {
  step "$1" | awk '
    !r && /^ *run: *\| *$/ { match($0, /^ */); ri = RLENGTH; r = 1; next }
    r && /^ *$/ { print ""; next }
    r { match($0, /^ */); if (RLENGTH <= ri) exit
        if (!bi) bi = RLENGTH
        print substr($0, bi + 1) }'
}

PREP_RUN=$(step_run "Prepare database")
[ -n "$PREP_RUN" ] || die "no run block in clj-check's \"Prepare database\" step"
PREP_ENV=$(step_env "Prepare database")
TEST_ENV=$(step_env "Run Clojure tests" | grep -v '^NODE_')
printf '%s\n' "$TEST_ENV" | grep -q '^DATABASE_URL=' || die "no DATABASE_URL in \"Run Clojure tests\""

# The step downloads migrate with curl; here migrate comes from its image.
MIGRATE_VERSION=$(printf '%s\n' "$PREP_RUN" | sed -n 's|^curl -L "https://github.com/golang-migrate/migrate/releases/download/\(v[0-9.]*\)/.*|\1|p')
[ -n "$MIGRATE_VERSION" ] || die "\"Prepare database\" no longer downloads migrate as expected; update scripts/server-tests.sh"
PREP_BODY=$(printf '%s\n' "$PREP_RUN" | grep -v -e '^curl -L "https://github.com/golang-migrate/' -e '^chmod +x migrate$')
[ "$(printf '%s\n' "$PREP_RUN" | wc -l)" -eq "$(( $(printf '%s\n' "$PREP_BODY" | wc -l) + 2 ))" ] ||
  die "\"Prepare database\" download lines changed; update scripts/server-tests.sh"

# --- Containers --------------------------------------------------------------

NET=sk-servertests-net
PG=sk-servertests-pg
RUN=sk-servertests-run
PREP=sk-servertests-prep
PROBE=sk-servertests-probe
M2=sk-servertests-m2
GITLIBS=sk-servertests-gitlibs

if [ -n "$(docker ps -aq --filter name=sk-servertests)" ]; then
  docker ps -a --filter name=sk-servertests --format '  {{.Names}} ({{.Status}})' >&2
  die "another run is using these containers (one run at a time). If none is running, remove them: docker rm -f \$(docker ps -aq --filter name=sk-servertests); docker network rm $NET"
fi

tmpdir=${TMPDIR:-/tmp}
TMP=$(mktemp -d "${tmpdir%/}/sk-servertests.XXXXXX")
cleanup() {
  docker rm -f "$RUN" "$PREP" "$PROBE" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -f "$TMP/migrate" "$TMP"/*.env "$TMP/prepare.sh" "$TMP/DohProbe.java" "$TMP/run.sh"
}
trap cleanup EXIT
trap 'echo; echo "server-tests: interrupted" >&2; exit 130' INT TERM HUP

printf '%s\n' "$PG_ENV" > "$TMP/pg.env"
printf '%s\n' "$PREP_ENV" > "$TMP/prep.env"
printf '%s\n' "$PREP_BODY" > "$TMP/prepare.sh"

for image in "$PG_IMAGE" "migrate/migrate:$MIGRATE_VERSION" "$IMAGE"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull -q "$image" >/dev/null || die "cannot pull $image"
done
docker volume create "$M2" >/dev/null
docker volume create "$GITLIBS" >/dev/null

cid=$(docker create "migrate/migrate:$MIGRATE_VERSION")
docker cp "$cid:/usr/local/bin/migrate" "$TMP/migrate" >/dev/null
docker rm "$cid" >/dev/null

# Asks the public DNS-over-HTTPS resolvers the server uses by default
# (default-dns-over-https-urls in server/src/sidekick/config.clj) for
# 127.0.0.1.nip.io, as sidekick.webhook-sender-test does.
doh_reachable() {
  cat > "$TMP/DohProbe.java" <<'EOF'
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

public class DohProbe {
  public static void main(String[] args) {
    HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();
    for (String url : new String[] {
        "https://cloudflare-dns.com/dns-query?name=127.0.0.1.nip.io&type=A",
        "https://dns.google/resolve?name=127.0.0.1.nip.io&type=A"}) {
      try {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
            .header("accept", "application/dns-json")
            .timeout(Duration.ofSeconds(8)).build();
        String body = client.send(req, HttpResponse.BodyHandlers.ofString()).body();
        if (body.contains("\"127.0.0.1\"")) System.exit(0);
      } catch (Exception e) {
        System.err.println(url + ": " + e);
      }
    }
    System.exit(1);
  }
}
EOF
  docker run --rm --name "$PROBE" -v "$TMP/DohProbe.java:/probe/DohProbe.java:ro" \
    --entrypoint java "$IMAGE" /probe/DohProbe.java >/dev/null 2>"$TMP/probe.log"
}

# The commands that run in the test container. CI fetches the :test alias's
# dependencies inside the test step; here they are fetched before it, so the
# timeout covers only the tests.
cat > "$TMP/run.sh" <<'EOF'
set -e
mkdir -p /w
tar -C /src --exclude=./target --exclude=./.cpcache -cf - . | tar -C /w -xf -
cd /w
quiet() {
  "$@" > /tmp/step.log 2>&1 || { cat /tmp/step.log; exit 2; }
}
# IPv4 only for the downloads: on some networks Maven over IPv6 crawls.
echo "== clojure -P"
quiet env JAVA_TOOL_OPTIONS=-Djava.net.preferIPv4Stack=true clojure -P
quiet env JAVA_TOOL_OPTIONS=-Djava.net.preferIPv4Stack=true clojure -P -M:test
echo "== clojure -T:build compile-java"
quiet clojure -T:build compile-java
echo "== clojure -M:test $*"
exec timeout -k 30 "${SERVER_TESTS_TIMEOUT}m" clojure -M:test "$@"
EOF

# One run: fresh Postgres, "Prepare database", the tests. $1 is the shard
# index or "", the rest goes to the runner. Sets RUN_STATUS and RUN_LOG.
run_once() {
  shard=$1; shift
  if [ -n "$shard" ]; then
    label="shard $shard of $NODE_COUNT"
    RUN_LOG="$TMP/shard-$shard.log"
  else
    label="selected tests"
    [ -z "$WHOLE" ] || label="whole suite"
    RUN_LOG="$TMP/tests.log"
  fi
  timeout_min=${TIMEOUT:-20}

  docker rm -f "$RUN" "$PREP" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  docker network create "$NET" >/dev/null
  docker run -d --name "$PG" --network "$NET" --env-file "$TMP/pg.env" "$PG_IMAGE" >/dev/null

  echo "== $label: Prepare database (from clojure.yml)"
  # Shares Postgres's network namespace, so the step's localhost URLs work as
  # in CI. GitHub runs a run block with bash -e and pipefail.
  if ! docker run --rm --name "$PREP" --network "container:$PG" --env-file "$TMP/prep.env" \
      -v "$ROOT/server/resources/migrations:/w/server/resources/migrations:ro" \
      -v "$TMP/migrate:/w/migrate:ro" -v "$TMP/prepare.sh:/w/prepare.sh:ro" -w /w \
      --entrypoint bash "$PG_IMAGE" --noprofile --norc -eo pipefail /w/prepare.sh > "$TMP/prepare.log" 2>&1; then
    cat "$TMP/prepare.log" >&2
    die "\"Prepare database\" failed"
  fi
  # The last migration applied, then what was undone and applied again.
  awk '/^[0-9]+\/u / && !d { last = $0 }
       /^[0-9]+\/d / && !d { print last; d = 1 }
       d && /^[0-9]+\/[ud] /' "$TMP/prepare.log"

  printf '%s\n' "$TEST_ENV" > "$TMP/test.env"
  [ -z "$shard" ] || printf 'NODE_INDEX=%s\nNODE_COUNT=%s\n' "$shard" "$NODE_COUNT" >> "$TMP/test.env"
  echo "SERVER_TESTS_TIMEOUT=$timeout_min" >> "$TMP/test.env"

  echo "== $label: tests in $IMAGE (timeout $timeout_min min)"
  docker run -d --name "$RUN" --network "container:$PG" --env-file "$TMP/test.env" \
    -v "$ROOT/server:/src:ro" -v "$TMP/run.sh:/run.sh:ro" \
    -v "$M2:/root/.m2" -v "$GITLIBS:/root/.gitlibs" \
    --entrypoint sh "$IMAGE" /run.sh "$@" >/dev/null
  # In the background so that a signal runs the trap at once (sh defers traps
  # until a foreground command ends, and "wait" returns early).
  docker logs -f "$RUN" 2>&1 | tee "$RUN_LOG" &
  wait $!
  RUN_STATUS=$(docker wait "$RUN")

  if [ "$RUN_STATUS" -eq 124 ]; then
    echo "server-tests: $label timed out after $timeout_min min; last test started:" >&2
    grep '^Testing ' "$RUN_LOG" | tail -n 1 >&2
  fi
  docker rm -f "$RUN" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}

# --- Run ----------------------------------------------------------------------

SKIPPED=
WHOLE=
[ $# -gt 0 ] || WHOLE=1
if [ -n "$WHOLE" ] && [ -z "$NO_SKIP" ]; then
  echo "== Checking public DNS-over-HTTPS for sidekick.webhook-sender-test"
  if ! doh_reachable; then
    SKIPPED=sidekick.webhook-sender-test
    sed 's/^/   /' "$TMP/probe.log" >&2
    cat >&2 <<EOF
!! NOTICE: Cloudflare and Google DNS-over-HTTPS do not answer from this
!! network, and sidekick.webhook-sender-test needs them. That namespace is
!! LEFT OUT of this run and the script will exit 3, not 0. CI runs it.
!! Run it anyway with --no-skip.
EOF
    set -- -r '^(?!sidekick\.webhook-sender-test$).*-test$'
  fi
elif [ -z "$NO_SKIP" ] && printf '%s\n' "$@" | grep -q -e webhook -e '^-r$' -e '^--namespace-regex' &&
    ! doh_reachable; then
  echo "server-tests: public DNS-over-HTTPS does not answer from this network; sidekick.webhook-sender-test fails or hangs if selected" >&2
fi

STATUS=0
TOTAL_TESTS=0
TOTAL_ASSERTIONS=0
TOTAL_FAILURES=0
TOTAL_ERRORS=0
add_totals() {
  ran=$(sed -n 's/^Ran \([0-9]*\) tests containing \([0-9]*\) assertions\.$/\1 \2/p' "$RUN_LOG" | tail -n 1)
  fe=$(sed -n 's/^\([0-9]*\) failures, \([0-9]*\) errors\.$/\1 \2/p' "$RUN_LOG" | tail -n 1)
  # shellcheck disable=SC2086 # split the numbers into $1 to $4
  set -- $ran $fe
  [ $# -eq 4 ] || return 0
  TOTAL_TESTS=$((TOTAL_TESTS + $1)); TOTAL_ASSERTIONS=$((TOTAL_ASSERTIONS + $2))
  TOTAL_FAILURES=$((TOTAL_FAILURES + $3)); TOTAL_ERRORS=$((TOTAL_ERRORS + $4))
}
record() {
  add_totals
  if [ "$RUN_STATUS" -eq 124 ]; then STATUS=124
  elif [ "$RUN_STATUS" -ne 0 ] && [ "$STATUS" -eq 0 ]; then STATUS=1
  fi
}

if [ -n "$ALL_SHARDS" ]; then
  i=0
  while [ "$i" -lt "$NODE_COUNT" ]; do
    run_once "$i" "$@"; record
    i=$((i + 1))
  done
else
  run_once "$SHARD" "$@"; record
fi

echo
echo "== Total: $TOTAL_TESTS tests, $TOTAL_ASSERTIONS assertions, $TOTAL_FAILURES failures, $TOTAL_ERRORS errors"
echo "== Logs: $TMP"
if [ "$STATUS" -ne 0 ]; then
  echo "== FAILED (exit $STATUS)"
  exit "$STATUS"
fi
if [ "$TOTAL_TESTS" -eq 0 ]; then
  echo "== FAILED: no tests ran (check the runner options)"
  exit 1
fi
if [ -n "$SKIPPED" ]; then
  echo "== INCOMPLETE: passed, but $SKIPPED was LEFT OUT (no public DNS-over-HTTPS here). Not a full pass; exit 3."
  exit 3
fi
echo "== PASSED"
