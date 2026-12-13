#!/usr/bin/env bash
# Run a local plugin suite. Set THERMITE_BIN to select the CLI and optionally
# THERMITE_REFERENCE to compare output and exit status with another executable.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
plugin=${1:?usage: plugintest-compare.sh plugin [--only text] [--quick] [--json]}
shift
[[ "$plugin" =~ ^[a-z0-9_-]+$ && -d "$root/plugins/$plugin/tests" ]] || exit 2
args=("$@")
while (($#)); do
  case "$1" in
    --quick|--json) ;;
    --only) [[ $# -gt 1 && $2 != -* ]] || exit 2; shift ;;
    *) echo "Only --only text, --quick and --json are supported" >&2; exit 2 ;;
  esac
  shift
done
bin=$(realpath "${THERMITE_BIN:-$root/blood/out/thermite}")
[[ -x "$bin" ]] || exit 2
if [[ -n ${THERMITE_REFERENCE:-} ]]; then
  reference=$(realpath "$THERMITE_REFERENCE")
  [[ -x "$reference" ]] || exit 2
fi
mkdir -p "$root/target/tmp"
work=$(mktemp -d "$root/target/tmp/plugintest.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
export TMPDIR="$work"
unset THERMITE_TAPE THERMITE_RUNTIME_TAPE
cd "$work"
mkdir plugins
cp -R "$root/plugins/$plugin" plugins/
test_args=(plugin test "plugins/$plugin" "${args[@]}")
if [[ -z ${THERMITE_REFERENCE:-} ]]; then
  "$bin" "${test_args[@]}"
  exit 0
fi
expected=0
actual=0
"$reference" "${test_args[@]}" >reference.txt 2>&1 || expected=$?
"$bin" "${test_args[@]}" >actual.txt 2>&1 || actual=$?
echo "$plugin: reference exit $expected, candidate exit $actual"
diff -u reference.txt actual.txt
[[ $expected == "$actual" ]]
