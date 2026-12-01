#!/bin/sh
# Runs the server (Clojure) tests on this machine the way the clj-check job in
# .github/workflows/clojure.yml does, with only Docker on the host.
#
# Kept in step with clojure.yml by reading the clj-check job of the checkout
# under test, not by copying it. Read and used:
#   - the service's image and its POSTGRES_* variables;
#   - java-version (the major Java of the test image);
#   - the job's timeout-minutes (default limit for the tests);
#   - "Prepare database": its env, its timeout-minutes, and its run block,
#     run as written except the two lines that download migrate; the migrate
#     version comes from the download URL;
#   - "Run Clojure tests": its env, NODE_COUNT included.
# Compared, and the script stops with exit 2 when they differ:
#   - the run of "Install Clojure dependencies" (clojure -P), "Compile java
#     src files" (clojure -T:build compile-java) and "Run Clojure tests"
#     (clojure -M:test), and their working-directory (server);
#   - the two download lines of "Prepare database".
# The DNS-over-HTTPS probe reads default-dns-over-https-urls from
# server/src/sidekick/config.clj. clojure.yml has a comment pointing here.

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
sk-servertests* and removed at the end with its anonymous volumes, also on
failure or Ctrl-C, except the dependency cache volumes sk-servertests-m2 and
sk-servertests-gitlibs.

Options:
  --shard N        Run CI's shard N only (NODE_INDEX=N, NODE_COUNT from the
                   workflow).
  --all-shards     Run every shard one after another, each on a fresh
                   database, as CI's matrix does, and add up the totals.
  --timeout MIN    Stop a run (one shard, or the whole suite) after MIN
                   minutes of tests and print the test that was running
                   (default: the clj-check job's timeout-minutes, 20).
                   "Prepare database" has its own limit, the step's
                   timeout-minutes (1).
  --cpus N         Cap the test container at N CPUs and Postgres at half of
                   that, at least 1 (default: half of the cores of this
                   machine or of Docker's VM, whichever has fewer, at least
                   2 but no more than Docker has, so the machine stays
                   usable). 0 or max: no cap. Also SERVER_TESTS_CPUS.
  --no-skip        Run sidekick.webhook-sender-test even when public
                   DNS-over-HTTPS is unreachable (it then fails or hangs).
  --dry-run        Read and check the workflow, print what a run would use,
                   and exit 0 without calling Docker.
  -h, --help       Show this text.

Test runner options go to clojure -M:test (sidekick.test-core), for example:
  scripts/server-tests.sh -n sidekick.config-test
  scripts/server-tests.sh -v sidekick.config-test/some-test
  scripts/server-tests.sh -r 'sidekick\.db\..*-test$'

Public DNS: sidekick.webhook-sender-test resolves names under nip.io through
the public DNS-over-HTTPS resolvers the server uses by default (Cloudflare and
Google, default-dns-over-https-urls in server/src/sidekick/config.clj). Before
every run the script asks those resolvers for 127.0.0.1.nip.io from a
container on the test image. When neither answers and no runner option is
given, it prints a notice, leaves that namespace out (runner option -r), and
exits 3 even if every other test passed, with an INCOMPLETE line at the end.
Any runner option, or --no-skip, turns that off: nothing is left out and the
script only prints a warning. Leaving the namespace out also moves the other
tests between shards, so per-shard counts then differ from CI's.

Exit status: 0 all selected tests passed; 1 a test failed or errored, the
runner exited non-zero, the test container ran out of memory, or no tests
ran; 2 usage or setup error (including a "Prepare database" step that fails
or passes its time limit, or a workflow the script no longer matches); 3
passed, but sidekick.webhook-sender-test was left out; 124 the tests passed
their time limit; 130 interrupted.

Measured on an Apple-silicon laptop (Docker in OrbStack, cache warm, setup
included): whole suite 3 to 7 minutes; --all-shards about 5 minutes; one
small namespace under a minute. The first run also downloads the images and
the dependencies into the cache volumes (about 11 minutes here).

Logs of each run stay in a temporary directory printed at the end.
Environment: SERVER_TESTS_CPUS sets the default of --cpus. SERVER_TESTS_IMAGE
overrides the Clojure image (default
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
CPUS=${SERVER_TESTS_CPUS:-}
TIMEOUT=
NO_SKIP=
DRY_RUN=
while [ $# -gt 0 ]; do
  case $1 in
    --shard) [ $# -ge 2 ] || die "--shard needs a number"; SHARD=$2; shift 2 ;;
    --all-shards) ALL_SHARDS=1; shift ;;
    --timeout) [ $# -ge 2 ] || die "--timeout needs minutes"; TIMEOUT=$2; shift 2 ;;
    --cpus) [ $# -ge 2 ] || die "--cpus needs a number"; CPUS=$2; shift 2 ;;
    --no-skip) NO_SKIP=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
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
# Docker's --cpus 0 means no cap. The default is set again below once
# Docker's own CPU count is known.
cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null) || cores=
case $cores in ''|*[!0-9]*|0) cores=4 ;; esac
# Half of $1 cores, at least 2 but no more than $1.
default_cpus() {
  c=$(($1 / 2))
  [ "$c" -ge 2 ] || c=2
  [ "$c" -le "$1" ] || c=$1
  echo "$c"
}
CPUS_GIVEN=$CPUS
[ -n "$CPUS" ] || CPUS=$(default_cpus "$cores")
[ "$CPUS" != max ] || CPUS=0
case $CPUS in
  *[!0-9.]*|*.*.*|.*|*.|'') die "--cpus needs a number of CPUs, 0 or max" ;;
esac
pg_cpus() { awk -v n="$CPUS" 'BEGIN { p = n / 2; if (p < 1) p = n < 1 ? n : 1; print p }'; }
PG_CPUS=$(pg_cpus)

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

JOB_TIMEOUT=$(printf '%s\n' "$JOB" | sed -n 's/^    timeout-minutes: *\([0-9]*\) *$/\1/p' | head -n 1)
[ -n "$JOB_TIMEOUT" ] || die "no timeout-minutes on clj-check"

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

# Prints the value of a step's own key ($2), from the lines before its run.
step_key() {
  step "$1" | awk -v key="$2" '
    /^ *run:/ && key != "run" { exit }
    $0 ~ "^ *(- )?" key ": " { v = $0; sub("^ *(- )?" key ": *", "", v); sub(/ *$/, "", v); print v; exit }'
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

# The commands the test container runs (run.sh below) are these steps' run.
for pair in "Install Clojure dependencies|clojure -P" \
            "Compile java src files|clojure -T:build compile-java" \
            "Run Clojure tests|clojure -M:test"; do
  name=${pair%%|*}; want=${pair#*|}
  got=$(step_key "$name" run)
  [ "$got" = "$want" ] ||
    die "clj-check's \"$name\" runs '${got:-nothing}', not '$want'; update scripts/server-tests.sh"
  dir=$(step_key "$name" working-directory)
  [ "$dir" = server ] ||
    die "clj-check's \"$name\" runs in '${dir:-the repository root}', not 'server'; update scripts/server-tests.sh"
done

PREP_RUN=$(step_run "Prepare database")
[ -n "$PREP_RUN" ] || die "no \"Prepare database\" step with a run block in clj-check"
PREP_TIMEOUT=$(step_key "Prepare database" timeout-minutes)
case $PREP_TIMEOUT in
  ''|*[!0-9]*)
    PREP_TIMEOUT=2
    echo "server-tests: \"Prepare database\" has no timeout-minutes; using $PREP_TIMEOUT min" >&2 ;;
esac
PREP_ENV=$(step_env "Prepare database")
printf '%s\n' "$PREP_ENV" | grep -q '^DATABASE_URL=' || die "no DATABASE_URL in \"Prepare database\""
TEST_ENV=$(step_env "Run Clojure tests" | grep -v '^NODE_')
printf '%s\n' "$TEST_ENV" | grep -q '^DATABASE_URL=' || die "no DATABASE_URL in \"Run Clojure tests\""

# The step downloads migrate with curl; here migrate comes from its image.
MIGRATE_VERSION=$(printf '%s\n' "$PREP_RUN" | sed -n 's|^curl -L "https://github.com/golang-migrate/migrate/releases/download/\(v[0-9.]*\)/.*|\1|p')
[ -n "$MIGRATE_VERSION" ] || die "\"Prepare database\" no longer downloads migrate as expected; update scripts/server-tests.sh"
PREP_BODY=$(printf '%s\n' "$PREP_RUN" | grep -v -e '^curl -L "https://github.com/golang-migrate/' -e '^chmod +x migrate$')
[ "$(printf '%s\n' "$PREP_RUN" | wc -l)" -eq "$(( $(printf '%s\n' "$PREP_BODY" | wc -l) + 2 ))" ] ||
  die "\"Prepare database\" download lines changed; update scripts/server-tests.sh"

DOH_URLS=$(awk '/^\(def default-dns-over-https-urls/ { f = 1 }
                f { while (match($0, /"https:[^"]*"/)) { print substr($0, RSTART + 1, RLENGTH - 2); $0 = substr($0, RSTART + RLENGTH) } }
                f && /\]\)/ { exit }' "$ROOT/server/src/sidekick/config.clj")
[ -n "$DOH_URLS" ] || die "no default-dns-over-https-urls in server/src/sidekick/config.clj"

if [ -n "$DRY_RUN" ]; then
  printf '%s\n' "Postgres image: $PG_IMAGE" "Postgres env:" "$PG_ENV" \
    "migrate image: migrate/migrate:$MIGRATE_VERSION" \
    "Prepare database (limit $PREP_TIMEOUT min), env:" "$PREP_ENV" "Prepare database, run:" "$PREP_BODY" \
    "Test image: $IMAGE" "Test env (NODE_COUNT=$NODE_COUNT):" "$TEST_ENV" \
    "Test timeout: ${TIMEOUT:-$JOB_TIMEOUT} min" \
    "CPUs: tests $CPUS, Postgres $PG_CPUS (0: no cap)" "DNS-over-HTTPS probe:" "$DOH_URLS" \
    "Runner options: $*"
  exit 0
fi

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
  die "another run is using these containers (one run at a time). If none is running, remove them: docker rm -f -v \$(docker ps -aq --filter name=sk-servertests); docker network rm $NET"
fi

# Docker's VM may have fewer CPUs than this machine, and docker run refuses a
# cap above its count. Without the count, the host's stands.
ncpu=$(docker info -f '{{.NCPU}}' 2>/dev/null) || ncpu=
case $ncpu in
  ''|*[!0-9]*|0) ;;
  *)
    if [ -z "$CPUS_GIVEN" ]; then
      [ "$ncpu" -ge "$cores" ] || CPUS=$(default_cpus "$ncpu")
    elif awk -v c="$CPUS" -v n="$ncpu" 'BEGIN { exit !(c > n) }'; then
      die "--cpus $CPUS is more than the $ncpu CPUs Docker has (docker info); use $ncpu or less, or max"
    fi
    PG_CPUS=$(pg_cpus) ;;
esac

tmpdir=${TMPDIR:-/tmp}
TMP=$(mktemp -d "${tmpdir%/}/sk-servertests.XXXXXX")
cleanup() {
  docker rm -f -v "$RUN" "$PREP" "$PROBE" "$PG" >/dev/null 2>&1 || true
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
docker volume create "$M2" >/dev/null || die "cannot create the volume $M2"
docker volume create "$GITLIBS" >/dev/null || die "cannot create the volume $GITLIBS"

cid=$(docker create "migrate/migrate:$MIGRATE_VERSION") || die "cannot create a container from migrate/migrate:$MIGRATE_VERSION"
docker cp "$cid:/usr/local/bin/migrate" "$TMP/migrate" >/dev/null || { docker rm -v "$cid" >/dev/null 2>&1; die "cannot copy migrate out of its image"; }
docker rm -v "$cid" >/dev/null || true

# Asks the DNS-over-HTTPS resolvers the server uses by default ($DOH_URLS)
# for 127.0.0.1.nip.io with an RFC 8484 GET, as sidekick.webhook-sender-test
# does through okhttp's DnsOverHttps.
doh_reachable() {
  cat > "$TMP/DohProbe.java" <<'EOF'
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;

public class DohProbe {
  public static void main(String[] urls) {
    ByteArrayOutputStream q = new ByteArrayOutputStream();
    q.writeBytes(new byte[] {0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0});
    for (String label : "127.0.0.1.nip.io".split("\\.")) {
      q.write(label.length());
      q.writeBytes(label.getBytes(StandardCharsets.US_ASCII));
    }
    q.writeBytes(new byte[] {0, 0, 1, 0, 1});
    String dns = Base64.getUrlEncoder().withoutPadding().encodeToString(q.toByteArray());
    byte[] answer = {0, 4, 127, 0, 0, 1};
    HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    for (String url : urls) {
      try {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url + "?dns=" + dns))
            .header("accept", "application/dns-message")
            .timeout(Duration.ofSeconds(5)).build();
        HttpResponse<byte[]> res = client.send(req, HttpResponse.BodyHandlers.ofByteArray());
        byte[] b = res.body();
        if (res.statusCode() == 200 && b.length > 12 && (b[3] & 0xF) == 0) {
          for (int i = 12; i + answer.length <= b.length; i++) {
            int j = 0;
            while (j < answer.length && b[i + j] == answer[j]) j++;
            if (j == answer.length) System.exit(0);
          }
        }
        System.err.println(url + ": HTTP " + res.statusCode() + ", no A record 127.0.0.1");
      } catch (Exception e) {
        System.err.println(url + ": " + e);
      }
    }
    System.exit(1);
  }
}
EOF
  # shellcheck disable=SC2086 # one argument per URL
  docker run --rm --name "$PROBE" --cpus "$CPUS" -v "$TMP/DohProbe.java:/probe/DohProbe.java:ro" \
    --entrypoint java "$IMAGE" /probe/DohProbe.java $DOH_URLS >/dev/null 2>"$TMP/probe.log"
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
  timeout_min=${TIMEOUT:-$JOB_TIMEOUT}

  docker rm -f -v "$RUN" "$PREP" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  docker network create "$NET" >/dev/null || die "cannot create the network $NET"
  docker run -d --name "$PG" --network "$NET" --cpus "$PG_CPUS" --env-file "$TMP/pg.env" "$PG_IMAGE" >/dev/null ||
    die "cannot start Postgres ($PG_IMAGE)"

  echo "== $label: Prepare database (from clojure.yml, limit $PREP_TIMEOUT min)"
  # Shares Postgres's network namespace, so the step's localhost URLs work as
  # in CI. GitHub runs a run block with bash -e and pipefail.
  docker run -d --name "$PREP" --network "container:$PG" --cpus "$PG_CPUS" --env-file "$TMP/prep.env" \
      -v "$ROOT/server/resources/migrations:/w/server/resources/migrations:ro" \
      -v "$TMP/migrate:/w/migrate:ro" -v "$TMP/prepare.sh:/w/prepare.sh:ro" -w /w \
      --entrypoint bash "$PG_IMAGE" --noprofile --norc -eo pipefail /w/prepare.sh >/dev/null ||
    die "cannot start the \"Prepare database\" container"
  start=$(date +%s)
  prep_error=
  while [ "$(docker inspect -f '{{.State.Running}}' "$PREP" 2>/dev/null)" = true ]; do
    if [ "$(docker inspect -f '{{.State.Running}}' "$PG" 2>/dev/null)" != true ]; then
      prep_error="Postgres stopped during \"Prepare database\""
      docker logs --tail 20 "$PG" >&2 2>&1 || true
      break
    fi
    if [ $(( $(date +%s) - start )) -ge $(( PREP_TIMEOUT * 60 )) ]; then
      prep_error="\"Prepare database\" did not finish within its $PREP_TIMEOUT min (the step's timeout-minutes)"
      break
    fi
    sleep 1
  done
  docker logs "$PREP" > "$TMP/prepare.log" 2>&1 || true
  if [ -z "$prep_error" ]; then
    prep_status=$(docker inspect -f '{{.State.ExitCode}}' "$PREP" 2>/dev/null || echo unknown)
    [ "$prep_status" = 0 ] || prep_error="\"Prepare database\" failed (exit $prep_status)"
  fi
  docker rm -f -v "$PREP" >/dev/null 2>&1 || true
  if [ -n "$prep_error" ]; then
    cat "$TMP/prepare.log" >&2
    die "$prep_error"
  fi
  # The last migration applied, then what was undone and applied again.
  awk '/^[0-9]+\/u / && !d { last = $0 }
       /^[0-9]+\/d / && !d { print last; d = 1 }
       d && /^[0-9]+\/[ud] /' "$TMP/prepare.log"

  printf '%s\n' "$TEST_ENV" > "$TMP/test.env"
  [ -z "$shard" ] || printf 'NODE_INDEX=%s\nNODE_COUNT=%s\n' "$shard" "$NODE_COUNT" >> "$TMP/test.env"
  echo "SERVER_TESTS_TIMEOUT=$timeout_min" >> "$TMP/test.env"

  echo "== $label: tests in $IMAGE (timeout $timeout_min min)"
  docker run -d --name "$RUN" --network "container:$PG" --cpus "$CPUS" --env-file "$TMP/test.env" \
    -v "$ROOT/server:/src:ro" -v "$TMP/run.sh:/run.sh:ro" \
    -v "$M2:/root/.m2" -v "$GITLIBS:/root/.gitlibs" \
    --entrypoint sh "$IMAGE" /run.sh "$@" >/dev/null ||
    die "cannot start the test container ($IMAGE)"
  # In the background so that a signal runs the trap at once (sh defers traps
  # until a foreground command ends, and "wait" returns early).
  docker logs -f "$RUN" 2>&1 | tee "$RUN_LOG" &
  wait $!
  RUN_STATUS=$(docker wait "$RUN") || RUN_STATUS=1
  RUN_OOM=$(docker inspect -f '{{.State.OOMKilled}}' "$RUN" 2>/dev/null) || RUN_OOM=
  docker rm -f -v "$RUN" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}

# --- Run ----------------------------------------------------------------------

SKIPPED=
WHOLE=
[ $# -gt 0 ] || WHOLE=1
echo "== Checking public DNS-over-HTTPS for sidekick.webhook-sender-test"
if ! doh_reachable; then
  sed 's/^/   /' "$TMP/probe.log" >&2
  if [ -n "$WHOLE" ] && [ -z "$NO_SKIP" ]; then
    SKIPPED=sidekick.webhook-sender-test
    cat >&2 <<EOF
!! NOTICE: the DNS-over-HTTPS resolvers do not answer from this network,
!! and sidekick.webhook-sender-test needs them. That namespace is LEFT OUT
!! of this run and the script will exit 3, not 0. CI runs it.
!! Run it anyway with --no-skip.
EOF
    set -- -r '^(?!sidekick\.webhook-sender-test$).*-test$'
  else
    echo "server-tests: WARNING: the DNS-over-HTTPS resolvers do not answer from this network; sidekick.webhook-sender-test fails or hangs if it runs" >&2
  fi
fi

STATUS=0
TOTAL_TESTS=0
TOTAL_ASSERTIONS=0
TOTAL_FAILURES=0
TOTAL_ERRORS=0
# Adds this run's summary to the totals. The runner's exit code is failures
# plus errors (mod 256), so the summary decides, not the code alone.
record() {
  ran=$(sed -n 's/^Ran \([0-9]*\) tests containing \([0-9]*\) assertions\.$/\1 \2/p' "$RUN_LOG" | tail -n 1)
  fe=$(sed -n 's/^\([0-9]*\) failures, \([0-9]*\) errors\.$/\1 \2/p' "$RUN_LOG" | tail -n 1)
  # shellcheck disable=SC2086 # split the numbers into $1 to $4
  set -- $ran $fe
  if [ $# -eq 4 ]; then
    TOTAL_TESTS=$((TOTAL_TESTS + $1)); TOTAL_ASSERTIONS=$((TOTAL_ASSERTIONS + $2))
    TOTAL_FAILURES=$((TOTAL_FAILURES + $3)); TOTAL_ERRORS=$((TOTAL_ERRORS + $4))
    if [ $(($3 + $4)) -ne 0 ] || [ "$RUN_STATUS" -ne 0 ]; then
      [ "$STATUS" -ne 0 ] || STATUS=1
    fi
  elif [ "$RUN_OOM" = true ]; then
    echo "server-tests: $label ran out of memory (the test container was killed, exit $RUN_STATUS)" >&2
    [ "$STATUS" -ne 0 ] || STATUS=1
  elif [ "$RUN_STATUS" -eq 124 ] || [ "$RUN_STATUS" -eq 137 ]; then
    # No summary and timeout(1)'s status: the limit was reached.
    echo "server-tests: $label timed out after $timeout_min min; last test started:" >&2
    grep '^Testing ' "$RUN_LOG" | tail -n 1 >&2
    STATUS=124
  elif [ "$STATUS" -eq 0 ]; then
    STATUS=1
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
