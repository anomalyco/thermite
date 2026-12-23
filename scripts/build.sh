#!/usr/bin/env bash
# From a clean checkout, with Node and Blood (including std-store) installed.
set -euo pipefail
cd "$(dirname "$0")/.."
source blood/scripts/toolchain.sh
[[ $(blood --version) == "blood 0.0.19 (#5e13f0cd,"* ]] || { echo "Install pinned Blood per blood/CONTRIBUTING.md" >&2; exit 1; }
# Limit concurrent code generation on a cold build, especially in CI.
export BLOOD_JOBS="${BLOOD_JOBS:-1}" BLOOD_THREADS="${BLOOD_THREADS:-2}"
export TMPDIR="${TMPDIR:-$PWD/blood/out/tmp}"
mkdir -p "$TMPDIR" blood/out

node blood/scripts/embed.mjs
node blood/scripts/embed_scaffold.mjs
cd blood
blood build tmcli.main -o out/thermite
