#!/bin/sh
# Resolve the platform package without a runtime or postinstall script.
set -eu
case "$(uname -sm)" in
  "Linux x86_64")  target=linux-x64 ;;
  "Linux aarch64") target=linux-arm64 ;;
  "Darwin arm64")  target=darwin-arm64 ;;
  *) echo "Thermite: unsupported platform $(uname -sm)" >&2; exit 1 ;;
esac
self=$0
while [ -L "$self" ]; do
  link=$(readlink "$self")
  case "$link" in
    /*) self=$link ;;
    *) self=$(dirname "$self")/$link ;;
  esac
done
dir=$(CDPATH='' cd -P "$(dirname "$self")/.." && pwd)
while [ "$dir" != / ]; do
  exe=$dir/node_modules/@anomaly/thermite-$target/thermite
  if [ -x "$exe" ]; then exec "$exe" "$@"; fi
  dir=$(dirname "$dir")
done
echo "Thermite: reinstall @anomaly/thermite with optional dependencies enabled ($target)" >&2
exit 1
