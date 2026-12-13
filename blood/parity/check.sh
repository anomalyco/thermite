#!/usr/bin/env bash
# Real Blood host, historical contract fixtures and local fakes only.
set -euo pipefail
cd "$(dirname "$0")/../.."
host=${1:-blood/out/thermite}
[[ -x "$host" ]] || { echo "missing Blood host: $host" >&2; exit 1; }
unset THERMITE_RUNTIME_TAPE THERMITE_TAPE
node --test blood/parity/*.test.mjs
node blood/parity/effect-window.mjs "$host"
node blood/parity/parity.mjs --blood "$host" --recovery
node blood/parity/parity.mjs --blood "$host" --diff
