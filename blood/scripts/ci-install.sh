#!/usr/bin/env bash
# Offline: BLOOD_REPO=/path/to/blood blood/scripts/ci-install.sh /path/to/blood-0.0.19-<host>.tar.gz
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
      digest=1ed9c1a22f26a5de04901a0cd2ac4e5dc86fc74dc1151231d30cc01f88a1b9c8
      ;;
    "Linux aarch64")
      host=linux-arm64
      digest=248d179c4d42c238a05ab8508b5de2c9ee32782290532274e8056393e46d1e90
      ;;
    "Darwin arm64")
      host=macos-arm64
      digest=7cbb55dae59d7224e2d1fb1c6a204a4d360105c258f7a8a0e463637ced922128
      ;;
    *)
      echo "No Blood v0.0.19 archive for $(uname -sm)" >&2
      exit 1
      ;;
  esac
  archive=${1:-}
  if [[ -z "$archive" ]]; then
    archive="$tmp/blood-0.0.19-$host.tar.gz"
    curl --fail --location --retry 3 --max-time 180 \
      "https://github.com/anomalyco/blood/releases/download/v0.0.19/${archive##*/}" -o "$archive"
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
