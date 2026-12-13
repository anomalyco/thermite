#!/usr/bin/env bash
# Prepare (never upload) the pinned Blood v0.0.2 toolchain bundle on Linux.
# Usage: blood/scripts/ci-bundle.sh path/to/blood path/to/blood-0.0.2-linux-x86_64.tar.gz
# Use the v0.0.2 asset verbatim. Its SHA-256 and source commit are from
# anomalyco/blood/releases/tag/v0.0.2. No compiler source is needed.
set -euo pipefail
repo=$(realpath "${1:?expected a Blood checkout with tag v0.0.2}")
archive=$(realpath "${2:?expected the official Linux x86_64 release archive}")
cd "$(dirname "$0")/../.."
mkdir -p target/tmp
dir=$(mktemp -d "$PWD/target/tmp/blood-bundle.XXXXXXXX")
trap 'rm -rf "$dir"' EXIT
rev=06e35d0ed7106a829a53524be2e0b570153c9649
[[ $(git -C "$repo" rev-parse 'v0.0.2^{commit}') == "$rev" ]] || { echo "Unexpected Blood tag" >&2; exit 1; }
echo "5280e3517a6a22f8406b9f608935ed25520a130fe6f776848696370f0e85982f  $archive" | sha256sum -c -
tar -xzf "$archive" -C "$dir" blood
git -C "$repo" archive "$rev" LICENSE std | tar -xf - -C "$dir"
printf 'Workspace { members: ["std"] }\n' > "$dir/workspace.blood"
# Normalize modes, ownership, order and dates. Plain GNU tar avoids differences
# between compressors. Include the upstream copyright and MIT license.
out=target/blood-0.0.2-linux-x86_64-ci.tar
chmod 755 "$dir/blood"
LC_ALL=C tar --format=gnu --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
  --mode='u=rwX,go=rX' -cf "$out" -C "$dir" LICENSE blood std workspace.blood
sha256sum "$out"
