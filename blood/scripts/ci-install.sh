#!/usr/bin/env bash
# Offline: BLOOD_REPO=/path/to/blood blood/scripts/ci-install.sh /path/to/blood-0.0.23-<host>.tar.gz
set -euo pipefail
cd "$(dirname "$0")/../.."
rev=$(node -p 'require("./blood/vendor.lock.json").blood.commit')
bin="$PWD/target/toolchains/$rev"
mkdir -p target
tmp=$(mktemp -d "$PWD/target/blood-install.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT

if [[ ! -x "$bin/blood" || ! -d "$bin/std-store" ]]; then
  case "$(uname -sm)" in
    "Linux x86_64")
      host=linux-x86_64
      digest=22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a
      ;;
    "Linux aarch64")
      host=linux-arm64
      digest=d91624e00ac7560d213b17b6e0e44bd147710971a15a4fbd6985bf6efb506d7e
      ;;
    "Darwin arm64")
      host=macos-arm64
      digest=f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355
      ;;
    *)
      echo "No Blood v0.0.23 archive for $(uname -sm)" >&2
      exit 1
      ;;
  esac
  archive=${1:-}
  if [[ -z "$archive" ]]; then
    archive="$tmp/blood-0.0.23-$host.tar.gz"
    curl --fail --location --retry 3 --max-time 180 \
      "https://github.com/anomalyco/blood/releases/download/v0.0.23/${archive##*/}" -o "$archive"
  fi
  node -e 'const digest = require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")
    if (digest !== process.argv[2]) throw Error(`Blood archive checksum mismatch: expected ${process.argv[2]}, got ${digest}`)' "$archive" "$digest"
  mkdir -p "$tmp/unpack" target/toolchains
  tar -xzf "$archive" -C "$tmp/unpack"
  test -x "$tmp/unpack/blood"
  test -d "$tmp/unpack/std-store"
  rm -rf "$bin"
  mv "$tmp/unpack" "$bin"
fi

if [[ -z ${BLOOD_REPO:-} ]]; then
  export BLOOD_REPO="$tmp/source"
  git init -q "$BLOOD_REPO"
  git -C "$BLOOD_REPO" fetch -q --depth=1 https://github.com/anomalyco/blood.git "$rev"
fi
node blood/scripts/vendor.mjs --restore blood

if [[ -n ${GITHUB_PATH:-} ]]; then
  printf '%s\n' "$bin" >> "$GITHUB_PATH"
else
  printf 'export PATH=%q:$PATH\n' "$bin"
fi
