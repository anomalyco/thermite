#!/usr/bin/env bash
# Bootstrap the exact compiler and sysroot used by this workspace, including
# the K2 service-bundle fix after v0.0.4. No release or upload is made.
set -euo pipefail
repo=$(realpath "${1:?expected a Blood source checkout}")
archive=$(realpath "${2:?expected the official Blood 0.0.4 release archive}")
cd "$(dirname "$0")/../.."
case "$(uname -sm)" in
  'Linux x86_64') digest=cddaa0e242eef2391072b46834c75c1e394effb2c5ccede9f8c17f779317e1d9 ;;
  'Darwin arm64') digest=ea74dcfabbfac2dbafaf3ae94ee6c6b4d213dad3d90ba48f9ed0ce3552ec5f03 ;;
  *) echo "No Blood bootstrap for $(uname -sm)" >&2; exit 1 ;;
esac
node -e 'const digest = require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")
  if (digest !== process.argv[2]) throw Error("Blood bootstrap checksum mismatch")' "$archive" "$digest"
rev=$(node -p 'require("./blood/vendor.lock.json").blood.commit')
[[ $(git -C "$repo" rev-parse "$rev^{commit}") == "$rev" ]]
mkdir -p target
work=$(mktemp -d "$PWD/target/bootstrap.XXXXXXXX")
trap 'chmod -R u+w "$work"; rm -rf "$work"' EXIT
mkdir "$work"/{src,seed,bin,tmp}
tar -xzf "$archive" -C "$work/seed" blood
git -C "$repo" archive "$rev" -- std compiler pkg docs bench playground package.blood workspace.blood \
  LICENSE README.md THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt | tar -xf - -C "$work/src"
(
  cd "$work/src"
  export TMPDIR="$work/tmp" BLOOD_STD_STORE=0 BLOOD_JOBS="${BLOOD_JOBS:-2}" BLOOD_THREADS="${BLOOD_THREADS:-2}"
  "$work/seed/blood" --db "$work/db" build blood.drive.main -o "$work/bin/blood"
  "$work/bin/blood" build --std-store "$work/bin/std-store"
)
"$work/bin/blood" --version
test -s "$work/bin/std-store/sysroot.k2"
mkdir -p target/toolchains
if [[ -e target/toolchains/$rev ]]; then
  echo "Toolchain already exists: target/toolchains/$rev" >&2; exit 1
fi
mv "$work/bin" "target/toolchains/$rev"
