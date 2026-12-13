#!/usr/bin/env bash
# Install Blood from the upstream release, or use an existing verified bundle:
#   blood/scripts/ci-install.sh target/blood-0.0.2-linux-x86_64-ci.tar
set -euo pipefail
asset=blood-0.0.2-linux-x86_64-ci.tar
root=$(cd "$(dirname "$0")/../.." && pwd)
if [[ $# == 0 ]]; then
  cd "$root"
  mkdir -p target/tmp
  src=$(mktemp -d "$PWD/target/tmp/toolchain.XXXXXXXX")
  trap 'rm -rf "$src"' EXIT
  archive=blood-0.0.2-linux-x86_64.tar.gz
  curl --fail --location --retry 3 --max-time 180 \
    "https://github.com/anomalyco/blood/releases/download/v0.0.2/$archive" -o "$src/$archive"
  git clone -q --depth=1 --branch v0.0.2 https://github.com/anomalyco/blood.git "$src/source"
  bash blood/scripts/ci-bundle.sh "$src/source" "$src/$archive"
  if [[ ! -d blood/pkg/http || ! -d blood/pkg/tls ]]; then
    BLOOD_REPO="$src/source" node blood/scripts/vendor.mjs --restore blood
  fi
  set -- "target/$asset"
fi
bundle=$(realpath "$1")
cd "$root"
export TMPDIR="$PWD/target/tmp"
mkdir -p "$TMPDIR"
echo "de9109ccf684e75223a49251c78e37771d189225cf5d4ca3186be6a7b8ec5939  $bundle" | sha256sum -c -
dir=$(mktemp -d "$PWD/target/blood-0.0.2.XXXXXXXX")
cd "$dir"
tar -xf "$bundle"
version=$(./blood --version)
echo "$version"
[[ "$version" == 'blood 0.0.2 (#cafc379c)' ]] || exit 1
# The upstream Linux archive lacks std-store. Build it beside the compiler
# from the pinned standard library, outside the Thermite workspace.
./blood build --std-store "$dir/std-store"
if [[ -n ${GITHUB_PATH:-} ]]; then
  echo "$dir" >> "$GITHUB_PATH"
else
  printf 'export PATH=%q:$PATH\n' "$dir"
fi
