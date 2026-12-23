#!/usr/bin/env bash
# sign-macos.sh <unsigned thermite-macos-arm64.tar.gz> <out dir>: unpacks the
# macOS release archive, signs the thermite CLI binary with the Developer ID
# identity (hardened runtime, secure timestamp; ad-hoc on dry runs), submits
# it to Apple's notary service (skipped on dry runs), and re-packs
# thermite-macos-arm64.tar.gz. The binary is treated as data here and is never
# executed.
#
# Environment: THERMITE_DRY_RUN; when not a dry run, THERMITE_SIGNING_IDENTITY,
# THERMITE_KEYCHAIN, THERMITE_NOTARY_KEY, THERMITE_NOTARY_KEY_ID,
# THERMITE_NOTARY_ISSUER (from macos-credentials.sh and workflow vars).
. "$(dirname "$0")/lib.sh"

input=$1
out=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/package" "$out"

tar -xzf "$input" -C "$work/package"
expected=$(printf '%s\n' LICENSE THIRD_PARTY.md UNICODE-LICENSE.txt VENDOR-LICENSE thermite | LC_ALL=C sort)
found=$(cd "$work/package" && find . -type f | sed 's|^\./||' | LC_ALL=C sort)
[ "$found" = "$expected" ] || die "Unexpected files in thermite-macos-arm64.tar.gz: $(diff <(echo "$expected") <(echo "$found") | grep '^[<>]' | tr '\n' ' ')"

bin="$work/package/thermite"
file -b "$bin" | grep -q 'Mach-O 64-bit executable arm64' || die "thermite is not an arm64 Mach-O executable"
chmod 755 "$bin"

if dry_run; then
  codesign --force --timestamp=none --options runtime --sign - "$bin"
else
  codesign --force --timestamp --options runtime \
    --keychain "$THERMITE_KEYCHAIN" --sign "$THERMITE_SIGNING_IDENTITY" "$bin"
fi
codesign --verify --strict --verbose=2 "$bin"

if ! dry_run; then
  /usr/bin/ditto -c -k "$bin" "$work/notarize.zip"
  xcrun notarytool submit "$work/notarize.zip" \
    --key "$THERMITE_NOTARY_KEY" \
    --key-id "$THERMITE_NOTARY_KEY_ID" \
    --issuer "$THERMITE_NOTARY_ISSUER" \
    --wait --timeout 45m
fi

archive="$out/thermite-macos-arm64.tar.gz"
COPYFILE_DISABLE=1 tar --no-mac-metadata --uid 0 --gid 0 --numeric-owner -C "$work/package" \
  -cf - thermite LICENSE VENDOR-LICENSE UNICODE-LICENSE.txt THIRD_PARTY.md | gzip -n > "$archive"
ls -l "$archive"
