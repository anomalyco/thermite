#!/usr/bin/env bash
set -euo pipefail
if [[ -n ${GITHUB_SHA:-} ]]; then
  head_sha=$(git rev-parse HEAD)
  [[ "$head_sha" == "$GITHUB_SHA" ]] || { echo "HEAD ($head_sha) != GITHUB_SHA ($GITHUB_SHA)" >&2; exit 1; }
fi
case "${CHANNEL:?}" in
  dev)
    [[ "$GITHUB_RUN_NUMBER" =~ ^[1-9][0-9]*$ ]]
    version="0.0.0-dev-$GITHUB_RUN_NUMBER"
    tag=""
    notes_url=""
    ;;
  stable)
    tags=$(git tag --list 'v*' --sort=-version:refname)
    last=$(awk '/^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/ {print; exit}' <<<"$tags")
    last=${last:-v0.0.0}
    IFS=. read -r major minor patch <<<"${last#v}"
    case "${BUMP:-patch}" in
      patch) version="$major.$minor.$((patch+1))" ;;
      minor) version="$major.$((minor+1)).0" ;;
      major) version="$((major+1)).0.0" ;;
      *) exit 1 ;;
    esac
    [[ -s "changelog/$version.md" ]] || { echo "Write changelog/$version.md before releasing stable" >&2; exit 1; }
    tag="v$version"
    notes_url="https://github.com/anomalyco/thermite/blob/${GITHUB_SHA:-dev}/changelog/$version.md"
    ;;
  *) exit 1 ;;
esac
{
  echo "version=$version"
  echo "channel=$CHANNEL"
  echo "tag=$tag"
  echo "notes-url=$notes_url"
  echo "service=https://anoma.ly/release"
} | tee -a "${GITHUB_OUTPUT:-/dev/null}"
