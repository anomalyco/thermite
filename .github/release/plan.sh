#!/usr/bin/env bash
set -euo pipefail
case "${CHANNEL:?}" in
  dev) [[ "$GITHUB_RUN_NUMBER" =~ ^[1-9][0-9]*$ ]]; version="0.0.0-dev-$GITHUB_RUN_NUMBER" ;;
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
    ;;
  *) exit 1 ;;
esac
echo "version=$version" | tee -a "${GITHUB_OUTPUT:-/dev/null}"
