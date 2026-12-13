#!/usr/bin/env bash
# Compare the static release with a stock build of the same Blood CLI.
set -euo pipefail
if [[ $# != 1 ]]; then echo "usage: $0 path/to/dynamic-thermite" >&2; exit 2; fi
dynamic=$(realpath "$1")
cd "$(dirname "$0")/../.."
out="$PWD/blood/release/target"
export LC_ALL=C
tmp=$(mktemp -d "$out/compare.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp" THERMITE_SCRATCH="$tmp"

strip --strip-all -o "$tmp/dynamic" "$dynamic"
cp "$out/thermite" "$tmp/static"
names=(dynamic static)
for name in "${names[@]}"; do
  bin="$tmp/$name"
  echo "$name: $(stat -c %s "$bin") bytes, $(gzip -n9c "$bin" | wc -c) gzipped"
  file "$bin"
  elf=$(readelf -WldV "$bin")
  grep -E 'interpreter|NEEDED' <<<"$elf" || true
  grep -oE 'GLIBC_[0-9.]+' <<<"$elf" | sort -Vu | tail -1 || true
  "$bin" reference > "$tmp/reference"
  cmp docs/reference.md "$tmp/reference"
  "$bin" --help > "$tmp/$name.help"
done
cmp "$tmp/dynamic.help" "$tmp/static.help"

# Run the real JavaScript VM, built-ins and local state with only the ELF and example mounted.
mkdir "$tmp/hello"
cp examples/hello/thermite.js "$tmp/hello/"
run() {
  bwrap --clearenv --ro-bind "$tmp/static" /thermite --bind "$tmp/hello" /hello \
    --chdir /hello --setenv HOME /hello --setenv TMPDIR /hello /thermite "$@"
}
run lock
run stage new dev
run plan --stage dev
run apply --stage dev --yes
grep -Ex 'hello, [0-9a-f]{8}' "$tmp/hello/out/hello.txt"
run destroy --stage dev --yes
test ! -e "$tmp/hello/out/hello.txt"

cd "$tmp"
for arg in --help reference; do
  commands=()
  for name in "${names[@]}"; do commands+=("./$name $arg"); done
  hyperfine --shell=none --warmup 10 --runs 100 --export-json "$out/$arg.json" "${commands[@]}"
done
