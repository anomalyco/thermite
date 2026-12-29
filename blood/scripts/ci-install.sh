#!/usr/bin/env bash
# Offline: BLOOD_REPO=/path/to/blood blood/scripts/ci-install.sh /path/to/blood-0.0.26-<host>.tar.gz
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
      digest=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6
      ;;
    "Linux aarch64")
      host=linux-arm64
      digest=5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870
      ;;
    "Darwin arm64")
      host=macos-arm64
      digest=d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028
      ;;
    *)
      echo "No Blood v0.0.26 archive for $(uname -sm)" >&2
      exit 1
      ;;
  esac
  archive=${1:-}
  if [[ -z "$archive" ]]; then
    archive="$tmp/blood-0.0.26-$host.tar.gz"
    curl --fail --location --retry 3 --max-time 180 \
      "https://github.com/anomalyco/blood/releases/download/v0.0.26/${archive##*/}" -o "$archive"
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
