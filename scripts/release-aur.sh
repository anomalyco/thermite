#!/bin/sh
# Stages and tests the AUR package thermite-bin from a release's Linux archives,
# without secrets. Runs on Arch (CI uses the archlinux:base-devel container).
# The Release workflow's AUR job pushes the staged files with
# .github/release/push-aur.sh, which holds the AUR key.
#
#   release-aur.sh stage <version> <x64 archive> <x64 url> <arm64 archive> <arm64 url> <dir>
#   release-aur.sh test  <dir>    # makepkg and verify package contents
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
usage() {
  echo "Usage: $0 stage <version> <x64 archive> <x64 url> <arm64 archive> <arm64 url> <dir> | test <dir>" >&2
  exit 1
}
[ $# -ge 1 ] || usage
mode=$1
shift

sha256_of() {
  sha256sum < "$1" | awk '{ print $1 }'
}

case "$mode" in
  stage)
    [ $# -eq 6 ] || usage
    version=$1 x64=$2 x64_url=$3 arm64=$4 arm64_url=$5 dir=$6
    printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'
    printf '%s\n' "$x64_url" | grep -Eq '^https://anoma\.ly/release/thermite/files/[0-9a-f]{64}/thermite-linux-x64\.tar\.gz$'
    printf '%s\n' "$arm64_url" | grep -Eq '^https://anoma\.ly/release/thermite/files/[0-9a-f]{64}/thermite-linux-arm64\.tar\.gz$'
    pkgver=$(printf '%s' "$version" | tr - _)
    for archive in "$x64" "$arm64"; do
      test -f "$archive"
      tar -tzf "$archive" | grep -qx thermite
    done
    mkdir -p "$dir"
    # makepkg uses a source already present under its file name, so `test`
    # downloads nothing.
    cp "$x64" "$dir/thermite-$pkgver-linux-x64.tar.gz"
    cp "$arm64" "$dir/thermite-$pkgver-linux-arm64.tar.gz"
    sed -e "s/@VERSION@/$pkgver/" \
      -e "s#@URL_X64@#$x64_url#" \
      -e "s#@URL_ARM64@#$arm64_url#" \
      -e "s/@SHA256_X64@/$(sha256_of "$x64")/" \
      -e "s/@SHA256_ARM64@/$(sha256_of "$arm64")/" \
      "$root/packaging/aur/PKGBUILD" > "$dir/PKGBUILD"
    if grep -q '@[A-Z0-9_]*@' "$dir/PKGBUILD"; then
      echo "PKGBUILD has an unfilled placeholder." >&2
      exit 1
    fi
    if command -v makepkg >/dev/null; then
      (cd "$dir" && makepkg --printsrcinfo > .SRCINFO)
    fi
    echo "$dir"
    ;;
  test)
    [ $# -eq 1 ] || usage
    dir=$1
    (cd "$dir" && makepkg --force --nodeps --noconfirm)
    built=$(cd "$dir" && makepkg --packagelist)
    test -f "$built"
    bsdtar -tf "$built" | grep -qx usr/bin/thermite
    bsdtar -tf "$built" | grep -qx usr/share/licenses/thermite-bin/LICENSE
    bsdtar -tf "$built" | grep -qx usr/share/licenses/thermite-bin/VENDOR-LICENSE
    bsdtar -tf "$built" | grep -qx usr/share/licenses/thermite-bin/UNICODE-LICENSE.txt
    bsdtar -tf "$built" | grep -qx usr/share/licenses/thermite-bin/THIRD_PARTY.md
    echo "$built"
    ;;
  *) usage ;;
esac
