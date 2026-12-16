#!/usr/bin/env bash
# Build from a disposable source tree. Versioned builds pin that exact version in thermite.lock.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ ${CHANNEL:?} == dev || $CHANNEL == stable ]]
[[ ${VERSION:?} =~ ^[0-9]+\.[0-9]+\.[0-9]+(-dev-[1-9][0-9]*)?$ ]]
if [[ $CHANNEL == dev ]]; then [[ $VERSION == 0.0.0-dev-* ]]; else [[ $VERSION != *-* ]]; fi
export BLOOD_JOBS=1 BLOOD_THREADS=2
source blood/scripts/toolchain.sh
node blood/scripts/embed.mjs --check
node blood/scripts/embed_scaffold.mjs --check
node blood/scripts/vendor.mjs --check
mkdir -p target
work=$(mktemp -d "$PWD/target/release-build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{blood,docs,smoke,package}
cp -R blood/{pkg,runtime,thermite,tmcli,embedding,workspace.blood,release} "$work/blood/"
cp docs/reference.md "$work/docs/"
sed -i "s/^const thermite.VERSION: str = .*$/const thermite.VERSION: str = \"$VERSION\"/" "$work/blood/thermite/version.blood"
sed -i "s/^const thermite.BUILD_CHANNEL: str = .*$/const thermite.BUILD_CHANNEL: str = \"$CHANNEL\"/" "$work/blood/thermite/version.blood"
grep -qx "const thermite.VERSION: str = \"$VERSION\"" "$work/blood/thermite/version.blood"
grep -qx "const thermite.BUILD_CHANNEL: str = \"$CHANNEL\"" "$work/blood/thermite/version.blood"
"$work/blood/release/build.sh"
bin="$work/package/thermite"
cp "$work/blood/release/target/thermite" "$bin"
[[ $("$bin" --version) == "thermite $VERSION" ]]
[[ $("$bin" --version --json | jq -er '[.version,.channel]|join("/")') == "$VERSION/$CHANNEL" ]]
(
  cd "$work/smoke"
  export HOME="$work" CI=true
  "$bin" init --json >/dev/null
  jq -e --arg v "$VERSION" '.thermite==$v' thermite.lock
  "$bin" plan --stage dev --json > plan.json
  "$bin" apply --stage dev --plan "$(jq -er .plan plan.json)" --json
  "$bin" destroy --stage dev --json
  "$bin" status --stage dev --json | jq -e '.resources==0'
)
cp LICENSE "$work/package/LICENSE"
cp blood/scripts/vendor/LICENSE "$work/package/VENDOR-LICENSE"
cp blood/scripts/vendor/UNICODE-LICENSE.txt "$work/package/"
cp THIRD_PARTY.md "$work/package/"
mkdir -p dist
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -C "$work/package" \
  -cf - thermite LICENSE VENDOR-LICENSE UNICODE-LICENSE.txt THIRD_PARTY.md | gzip -n > dist/thermite-linux-x64.tar.gz
sha256sum dist/thermite-linux-x64.tar.gz
