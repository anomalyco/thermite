#!/usr/bin/env bash
# scripts/check.sh                    deps, build, test, parity, scenarios and plugins
# scripts/check.sh --fast             deps, build and test (reuse THERMITE_BIN if set)
# scripts/check.sh <part> ...         named parts in order
#
# CI: scripts/check.sh deps build (vendor pins, Blood check, unit tests and binary).
# Distribute blood/out/thermite, chmod +x and export THERMITE_BIN="$PWD/blood/out/thermite".
# Each of these jobs then needs only Node and that executable:
#   scripts/check.sh test             semantics, concurrency and acceptance
#   scripts/check.sh parity           historical contracts and recovery on Blood
#   scripts/check.sh scenarios        run without updating RESULTS.md
#   scripts/check.sh plugins aws 1/4  one-based shard; also cloudflare 1/2 and rest 1/1
#   scripts/check.sh plugins --provider aws --shard 1/4
# Without THERMITE_BIN, binary consumers build from source once per invocation.
set -euo pipefail
if [[ -n ${THERMITE_BIN:-} && $THERMITE_BIN != /* ]]; then
  export THERMITE_BIN="$PWD/$THERMITE_BIN"
fi
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.local/blood"
export TMPDIR="${TMPDIR:-$PWD/blood/out/tmp}"
mkdir -p "$TMPDIR"
unset THERMITE_RUNTIME_TAPE THERMITE_TAPE

binary() {
  if [[ -z ${THERMITE_BIN:-} ]]; then
    scripts/build.sh
    export THERMITE_BIN="$PWD/blood/out/thermite"
  fi
  if [[ ! -f $THERMITE_BIN || ! -x $THERMITE_BIN ]]; then
    echo "Expected an executable at $THERMITE_BIN; set THERMITE_BIN or unset it to build locally." >&2
    exit 1
  fi
}

test_cli() {
  binary
  node blood/semantics/run.mjs --blood "$THERMITE_BIN"
  node blood/concurrency/test.mjs "$THERMITE_BIN"
  node blood/concurrency/plugin-test.mjs "$THERMITE_BIN"
  node blood/workers/scheduler-test.mjs "$THERMITE_BIN"
  node blood/workers/exec-test.mjs "$THERMITE_BIN"
  node --test --test-concurrency=1 blood/scenarios/*.test.mjs blood/acceptance/*.test.mjs
}

plugins() {
  binary
  node scripts/test-plugins.mjs --bin "$THERMITE_BIN" --provider "$1" --shard "$2"
}

build=(build)
if [[ -n ${THERMITE_BIN:-} ]]; then build=(); fi
if [[ $# == 0 ]]; then
  set -- deps "${build[@]}" test parity scenarios plugins
elif [[ $1 == --fast ]]; then
  [[ $# == 1 ]] || { echo "--fast takes no parts" >&2; exit 2; }
  set -- deps "${build[@]}" test
fi

while (( $# )); do
  part=$1
  shift
  case "$part" in
    deps) node blood/scripts/vendor.mjs --check ;;
    lint)
      node blood/scripts/embed.mjs --check
      node blood/scripts/embed_scaffold.mjs --check
      (cd blood && blood check)
      ;;
    build)
      scripts/build.sh
      export THERMITE_BIN="$PWD/blood/out/thermite"
      (cd blood && blood check && blood test)
      ;;
    test) test_cli ;;
    parity)
      binary
      blood/parity/check.sh "$THERMITE_BIN"
      ;;
    scenarios)
      binary
      if [[ ${1:-} == -- ]]; then
        shift
        exec node blood/scenarios/run.mjs --bin "$THERMITE_BIN" "$@"
      fi
      node blood/scenarios/run.mjs --bin "$THERMITE_BIN"
      ;;
    plugins)
      case ${1:-} in
        --provider)
          binary
          exec node scripts/test-plugins.mjs --bin "$THERMITE_BIN" "$@"
          ;;
        aws|cloudflare|rest)
          provider=$1
          shift
          shard=1/1
          if [[ ${1:-} == */* ]]; then shard=$1; shift; fi
          plugins "$provider" "$shard"
          ;;
        ""|build|test|deps|lint|parity|scenarios)
          for provider in aws cloudflare rest; do plugins "$provider" 1/1; done
          ;;
        *) echo "usage: scripts/check.sh plugins [aws|cloudflare|rest [i/n]]" >&2; exit 2 ;;
      esac
      ;;
    *) echo "unknown part $part: deps, lint, build, test, parity, scenarios, plugins or --fast alone" >&2; exit 2 ;;
  esac
done
