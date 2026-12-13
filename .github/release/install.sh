#!/bin/sh
# curl -fsSL https://anoma.ly/release/thermite/cli/stable/install | sh
set -eu
channel=${THERMITE_CHANNEL:-stable}
case "$channel" in dev|stable) ;; *) echo "Use THERMITE_CHANNEL=stable or dev" >&2; exit 1 ;; esac
[ "$(uname -sm)" = "Linux x86_64" ] || { echo "Thermite currently ships for Linux x86-64" >&2; exit 1; }
for tool in curl jq tar sha256sum; do command -v "$tool" >/dev/null || { echo "Install $tool first" >&2; exit 1; }; done
dir=${THERMITE_INSTALL_DIR:-"$HOME/.local/bin"}
mkdir -p "$dir"
tmp=$(mktemp -d "$dir/.thermite-install.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
fetch() { curl -fsS --retry 3 --max-time 180 -A "thermite/$channel/0.0.0/installer" "https://anoma.ly$1" -o "$2"; }
fetch "/release/thermite/cli/$channel.json" "$tmp/manifest"
jq -e --arg channel "$channel" '
  select(.schema == 1 and .app == "thermite" and .artifact == "cli" and .channel == $channel) |
  .release.targets["linux-x64"] |
  select((.sha256 | test("^[a-f0-9]{64}$")) and (.size > 0) and
    .url == ("/release/thermite/files/" + .sha256 + "/thermite-linux-x64.tar.gz"))
' "$tmp/manifest" > "$tmp/target"
fetch "$(jq -r .url "$tmp/target")" "$tmp/archive"
[ "$(wc -c < "$tmp/archive")" -eq "$(jq -r .size "$tmp/target")" ] || { echo "Unexpected size" >&2; exit 1; }
echo "$(jq -r .sha256 "$tmp/target")  $tmp/archive" | sha256sum -c -
tar -xzf "$tmp/archive" -C "$tmp" thermite
[ -f "$tmp/thermite" ] && [ ! -L "$tmp/thermite" ] || exit 1
chmod 755 "$tmp/thermite"
mv -fT "$tmp/thermite" "$dir/thermite"
echo "Installed thermite $(jq -r .release.version "$tmp/manifest") in $dir"
