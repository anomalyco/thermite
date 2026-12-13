#!/usr/bin/env bash
# From a clean checkout, with Node and Blood (including std-store) installed.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.local/blood"
# Limit concurrent code generation on a cold build, especially in CI.
export B2_JOBS="${B2_JOBS:-1}" BLOOD_THREADS="${BLOOD_THREADS:-2}"
export TMPDIR="${TMPDIR:-$PWD/blood/out/tmp}"
mkdir -p "$TMPDIR" blood/out

node blood/scripts/embed.mjs
node blood/scripts/embed_scaffold.mjs
cd blood
blood build thermite.main -o out/thermite
