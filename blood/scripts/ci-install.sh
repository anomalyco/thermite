#!/usr/bin/env bash
# Offline: BLOOD_REPO=/path/to/blood blood/scripts/ci-install.sh /path/to/blood-0.0.4-<host>.tar.gz
set -euo pipefail
cd "$(dirname "$0")/../.."
rev=$(node -p 'require("./blood/vendor.lock.json").blood.commit')
bin="$PWD/target/toolchains/$rev"
mkdir -p target
tmp=$(mktemp -d "$PWD/target/blood-install.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
if [[ -z ${BLOOD_REPO:-} ]]; then
  export BLOOD_REPO="$tmp/source"
  git init -q "$BLOOD_REPO"
  git -C "$BLOOD_REPO" fetch -q --depth=1 https://github.com/anomalyco/blood.git "$rev"
fi
if [[ ! -x "$bin/blood" || ! -s "$bin/std-store/sysroot.k2" ]]; then
  archive=${1:-}
  if [[ -z "$archive" ]]; then
    case "$(uname -sm)" in
      "Linux x86_64") host=linux-x86_64 ;;
      "Darwin arm64") host=macos-arm64 ;;
      *) echo "No Blood bootstrap for $(uname -sm)" >&2; exit 1 ;;
    esac
    archive="$tmp/blood-0.0.4-$host.tar.gz"
    curl --fail --location --retry 3 --max-time 180 \
      "https://github.com/anomalyco/blood/releases/download/v0.0.4/${archive##*/}" -o "$archive"
  fi
  bash blood/scripts/ci-bundle.sh "$BLOOD_REPO" "$archive"
fi
node blood/scripts/vendor.mjs --restore blood
if [[ -n ${GITHUB_PATH:-} ]]; then
  printf '%s\n' "$bin" >> "$GITHUB_PATH"
else
  printf 'export PATH=%q:$PATH\n' "$bin"
fi
