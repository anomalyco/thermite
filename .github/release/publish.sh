#!/usr/bin/env bash
set -euo pipefail
[[ ${DIGEST:?} =~ ^[0-9a-f]{64}$ ]]
echo "$DIGEST  dist/thermite-linux-x64.tar.gz" | sha256sum -c -
notes=
case "${CHANNEL:?}" in
  dev) [[ $VERSION == "0.0.0-dev-$GITHUB_RUN_NUMBER" ]] ;;
  stable)
    [[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
    notes="https://github.com/anomalyco/thermite/blob/$GITHUB_SHA/changelog/$VERSION.md"
    ;;
  *) exit 1 ;;
esac
jq -n --arg channel "$CHANNEL" --arg version "$VERSION" --arg notes "$notes" \
  '{channel:$channel,version:$version,distributions:[{kind:"direct"}]} +
   (if $notes=="" then {} else {notes_url:$notes} end)' > release.json
curl -fsS --retry 3 --max-time 60 https://anoma.ly/release/client.sh -o "$RUNNER_TEMP/client.sh"
echo "1bd87dd8ee6249d7d2ace5c407edd79b9e5d667814eae4b508d5b28c355c630c  $RUNNER_TEMP/client.sh" | sha256sum -c -
sed "s/THERMITE_CHANNEL:-stable/THERMITE_CHANNEL:-$CHANNEL/" .github/release/install.sh > "$RUNNER_TEMP/install.sh"
bash "$RUNNER_TEMP/client.sh" publish --app thermite --artifact cli --release release.json \
  --target linux-x64=dist/thermite-linux-x64.tar.gz \
  --target "install=$RUNNER_TEMP/install.sh" --verify-downloads --out manifest.json
