#!/bin/sh
# curl -fsSL https://anoma.ly/release/thermite/cli/stable/install | sh
set -eu
channel=${THERMITE_CHANNEL:-stable}
case "$channel" in dev|stable) ;; *) echo "Use THERMITE_CHANNEL=stable or dev" >&2; exit 1 ;; esac
case "$(uname -sm)" in
  "Linux x86_64")  target=linux-x64 ;;
  "Linux aarch64") target=linux-arm64 ;;
  "Darwin arm64")  target=macos-arm64 ;;
  *) echo "Thermite currently ships for Linux (x86_64, arm64) and macOS (arm64); got $(uname -sm)" >&2; exit 1 ;;
esac
for tool in curl jq tar; do command -v "$tool" >/dev/null || { echo "Install $tool first" >&2; exit 1; }; done
if command -v sha256sum >/dev/null; then
  check_sha256() { sha256sum -c -; }
elif command -v shasum >/dev/null; then
  check_sha256() { shasum -a 256 -c -; }
else
  echo "Install sha256sum or shasum first" >&2
  exit 1
fi
dir=${THERMITE_INSTALL_DIR:-"$HOME/.local/bin"}
mkdir -p "$dir"
[ ! -d "$dir/thermite" ] || { echo "$dir/thermite is a directory" >&2; exit 1; }
tmp=$(mktemp -d "$dir/.thermite-install.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
fetch() { curl -fsS --retry 3 --max-time 180 -A "thermite/$channel/0.0.0/installer" "https://anoma.ly$1" -o "$2"; }
fetch "/release/thermite/cli/$channel.json" "$tmp/manifest"
jq -e --arg channel "$channel" --arg target "$target" '
  select(.schema == 1 and .app == "thermite" and .artifact == "cli" and .channel == $channel) |
  .release.targets[$target] |
  select((.sha256 | test("^[a-f0-9]{64}$")) and (.size > 0) and
    .url == ("/release/thermite/files/" + .sha256 + "/thermite-" + $target + ".tar.gz"))
' "$tmp/manifest" > "$tmp/target"
fetch "$(jq -r .url "$tmp/target")" "$tmp/archive"
[ "$(wc -c < "$tmp/archive" | tr -d ' ')" -eq "$(jq -r .size "$tmp/target")" ] || { echo "Unexpected size" >&2; exit 1; }
printf '%s  %s\n' "$(jq -r .sha256 "$tmp/target")" "$tmp/archive" | check_sha256
tar -xzf "$tmp/archive" -C "$tmp" thermite
[ -f "$tmp/thermite" ] && [ ! -L "$tmp/thermite" ] || exit 1
chmod 755 "$tmp/thermite"
mv -f "$tmp/thermite" "$dir/thermite"
root=$(cd "$dir" && pwd -P)
jq -nc --arg channel "$channel" --arg root "$root" \
  '{app:"thermite",artifact:"cli",channel:$channel,method:"direct",root:$root}' \
  > "$tmp/install.json"
chmod 644 "$tmp/install.json"
mv -f "$tmp/install.json" "$dir/install.json"
echo "Installed thermite $(jq -r .release.version "$tmp/manifest") ($target) in $dir"
