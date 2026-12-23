#!/bin/sh
# Publishes Thermite to the Anomaly release service through its shared client,
# vendored as release-client.sh, so nothing fetched at run time executes here.
# Runs only in the Release workflow's publish jobs, which have `id-token: write`.
#
#   release-service.sh publish <dist> [notes-url]    # upload every target, then the release
#   release-service.sh distribution <kind> <version> # a package manager now serves <version>
#
# RELEASE is https://anoma.ly/release; THERMITE_VERSION the version;
# THERMITE_RELEASE_CHANNEL the channel (default stable). `publish` writes
# <dist>/manifest.json.
set -eu

: "${RELEASE:?Set RELEASE to the release service origin}"
: "${THERMITE_VERSION:?Set THERMITE_VERSION}"
channel=${THERMITE_RELEASE_CHANNEL:-stable}
case "$RELEASE" in
  https://anoma.ly/release) ;;
  *) echo "RELEASE must be https://anoma.ly/release." >&2; exit 1 ;;
esac

temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT HUP INT TERM
client() { RELEASE=$RELEASE bash "$(dirname "$0")/release-client.sh" "$@"; }

distributions='[
  {"kind": "brew", "formula": "anomalyco/tap/thermite", "command": "brew upgrade anomalyco/tap/thermite"},
  {"kind": "aur", "package": "thermite-bin", "command": "yay -Syu thermite-bin"},
  {"kind": "npm", "package": "@anomaly/thermite", "command": "npm install -g @anomaly/thermite@latest"}
]'

publish() {
  dist=$1
  notes_url=${2:-}
  version=$THERMITE_VERSION
  set --
  for target in linux-x64 linux-arm64 macos-arm64; do
    archive="$dist/thermite-$target.tar.gz"
    [ -f "$archive" ] || { echo "Missing release archive: $archive" >&2; exit 1; }
    set -- "$@" --target "$target=$archive=thermite-$target.tar.gz"
  done
  [ -f "$dist/install.sh" ] || { echo "Missing installer: $dist/install.sh" >&2; exit 1; }
  set -- "$@" --target "install=$dist/install.sh=install.sh"
  if [ "$channel" = stable ]; then
    jq -n --arg channel "$channel" --arg version "$version" --arg notes_url "$notes_url" \
      --argjson distributions "$distributions" \
      '{channel: $channel, version: $version, distributions: ([{kind: "direct"}] + $distributions)} +
       (if $notes_url == "" then {} else {notes_url: $notes_url} end)' > "$temporary/release.json"
  else
    jq -n --arg channel "$channel" --arg version "$version" \
      '{channel: $channel, version: $version, distributions: [{kind: "direct"}]}' > "$temporary/release.json"
  fi
  client publish --app thermite --artifact cli --release "$temporary/release.json" \
    --out "$dist/manifest.json" --verify-downloads "$@"
}

distribution() {
  entry=$(printf '%s' "$distributions" | jq -ec --arg kind "$1" --arg version "$2" \
    'map(select(.kind == $kind))[0] // error("unknown distribution \($kind)") | . + {version: $version}')
  client distribution --app thermite --artifact cli --channel "$channel" --entry "$entry"
}

case "${1:-}" in
  publish)
    [ $# -eq 2 ] || [ $# -eq 3 ] || { echo "Usage: $0 publish <dist> [notes-url]" >&2; exit 1; }
    publish "$2" "${3:-}"
    ;;
  distribution)
    [ $# -eq 3 ] || { echo "Usage: $0 distribution <kind> <version>" >&2; exit 1; }
    distribution "$2" "$3"
    ;;
  *)
    echo "Usage: $0 publish <dist> [notes-url] | distribution <kind> <version>" >&2
    exit 1
    ;;
esac
