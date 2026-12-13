#!/usr/bin/env bash
# Compatibility entry point. See vendor.mjs for offline checks and pinned updates.
set -euo pipefail
exec node "$(dirname "$0")/vendor.mjs" --update psychoscript "$@"
