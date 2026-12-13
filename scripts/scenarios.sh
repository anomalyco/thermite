#!/usr/bin/env bash
# With no filter, run all scenarios and update scenarios/RESULTS.md.
set -euo pipefail
if [[ $# == 0 ]]; then set -- --results scenarios/RESULTS.md; fi
exec "$(dirname "$0")/check.sh" scenarios -- "$@"
