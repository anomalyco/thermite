#!/usr/bin/env bash
# From anywhere in a checkout with the toolchain in blood/CONTRIBUTING.md.
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C
[[ $(uname -sm) == "Linux x86_64" ]] || { echo "expected Linux x86_64" >&2; exit 1; }
[[ $(blood --version) == "blood 0.0.19 (#5e13f0cd,"* ]] || { echo "expected Blood 0.0.19" >&2; exit 1; }

mkdir -p release/target
export TMPDIR
TMPDIR=$(mktemp -d "$PWD/release/target/build.XXXXXXXX")
trap 'rm -rf "$TMPDIR"' EXIT
# Use the driver for the final link even on toolchains with cached direct LLD recipes.
# Use the generic x86-64 baseline instead of requiring Blood's default x86-64-v3.
export BLOOD_CC="$PWD/release/static-clang" BLOOD_DIRECT_LD=0 BLOOD_CPU=x86-64
bin="$TMPDIR/thermite"
time blood build tmcli.main -o "$bin"
strip --strip-all "$bin"

# A successful compiler invocation doesn't prove our linker override took effect.
elf=$(readelf -Whld "$bin")
if grep -Eq 'INTERP|\(NEEDED\)' <<<"$elf" || ! grep -Eq 'Type: +DYN ' <<<"$elf"; then
  echo "expected a static PIE without an interpreter or shared libraries" >&2
  exit 1
fi
env -i "$bin" reference > "$TMPDIR/reference"
cmp "$TMPDIR/reference" ../docs/reference.md
mv -f "$bin" release/target/thermite
cd release/target
sha256sum thermite
