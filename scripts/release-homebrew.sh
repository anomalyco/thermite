#!/bin/sh
# Renders the Homebrew formula anomalyco/tap/thermite (anomalyco/homebrew-tap,
# thermite.rb at tap root) from packaging/homebrew/thermite.rb, without secrets.
# The Release workflow's Homebrew job pushes it with .github/release/push-homebrew.sh.
#
#   release-homebrew.sh render <version> \
#     <macos-arm64-url> <macos-arm64-sha256> \
#     <linux-x64-url> <linux-x64-sha256> \
#     <linux-arm64-url> <linux-arm64-sha256> <out>
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
usage() {
  echo "Usage: $0 render <version> <macos-arm64-url> <macos-arm64-sha256> <linux-x64-url> <linux-x64-sha256> <linux-arm64-url> <linux-arm64-sha256> <out>" >&2
  exit 1
}

case "${1:-}" in
  render)
    [ $# -eq 9 ] || usage
    version=$2
    macos_url=$3 macos_sha=$4
    linux_x64_url=$5 linux_x64_sha=$6
    linux_arm64_url=$7 linux_arm64_sha=$8
    out=$9
    printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'
    for sha in "$macos_sha" "$linux_x64_sha" "$linux_arm64_sha"; do
      printf '%s\n' "$sha" | grep -Eq '^[0-9a-f]{64}$'
    done
    printf '%s\n' "$macos_url" | grep -Eq '^https://anoma\.ly/release/thermite/files/[0-9a-f]{64}/thermite-macos-arm64\.tar\.gz$'
    printf '%s\n' "$linux_x64_url" | grep -Eq '^https://anoma\.ly/release/thermite/files/[0-9a-f]{64}/thermite-linux-x64\.tar\.gz$'
    printf '%s\n' "$linux_arm64_url" | grep -Eq '^https://anoma\.ly/release/thermite/files/[0-9a-f]{64}/thermite-linux-arm64\.tar\.gz$'
    sed -e "s|@VERSION@|$version|" \
      -e "s|@URL_MACOS_ARM64@|$macos_url|" \
      -e "s|@SHA256_MACOS_ARM64@|$macos_sha|" \
      -e "s|@URL_LINUX_X64@|$linux_x64_url|" \
      -e "s|@SHA256_LINUX_X64@|$linux_x64_sha|" \
      -e "s|@URL_LINUX_ARM64@|$linux_arm64_url|" \
      -e "s|@SHA256_LINUX_ARM64@|$linux_arm64_sha|" \
      "$root/packaging/homebrew/thermite.rb" > "$out"
    if grep -q '@[A-Z0-9_]*@' "$out"; then
      echo "The formula has an unfilled placeholder." >&2
      exit 1
    fi
    echo "$out"
    ;;
  *) usage ;;
esac
