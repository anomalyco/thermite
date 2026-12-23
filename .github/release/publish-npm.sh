#!/usr/bin/env bash
# publish-npm.sh <npm-stage dir>: publishes the 3 platform packages and then
# @anomaly/thermite via npm OIDC trusted publishing (--provenance).
# Package names, version, publishConfig, and absence of install scripts are
# verified directly from each tarball's package.json (treated as data).
. "$(dirname "$0")/lib.sh"

npm_dir=$(posix "${1:?Usage: publish-npm.sh <dir>}")
: "${THERMITE_VERSION:?Set THERMITE_VERSION}"
[[ "$THERMITE_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "npm publishes stable versions only, got $THERMITE_VERSION"

expected=(
  "@anomaly/thermite-linux-x64"
  "@anomaly/thermite-linux-arm64"
  "@anomaly/thermite-darwin-arm64"
  "@anomaly/thermite"
)

shopt -s nullglob
files=("$npm_dir"/*.tgz)
[ "${#files[@]}" -eq "${#expected[@]}" ] || die "Expected ${#expected[@]} tarballs in $npm_dir, found ${#files[@]}"

list=$(mktemp)
trap 'rm -f "$list"' EXIT

for file in "${files[@]}"; do
  IFS=$'\t' read -r name version extra_config has_install < <(tar -xzOf "$file" package/package.json |
    jq -r '[.name, .version, ((.publishConfig // {}) | keys - ["access"] | length > 0),
      ((.scripts // {}) | (has("preinstall") or has("install") or has("postinstall")))] | @tsv')
  printf '%s\n' "${expected[@]}" | grep -qxF -- "$name" || die "Unexpected package $name in $file"
  if cut -f1 "$list" | grep -qxF -- "$name"; then die "Duplicate package $name"; fi
  [ "$version" = "$THERMITE_VERSION" ] || die "$name has version $version, expected $THERMITE_VERSION"
  [ "$extra_config" = false ] || die "$name sets publishConfig beyond access"
  [ "$has_install" = false ] || die "$name has an install script"
  printf '%s\t%s\n' "$name" "$file" >> "$list"
done
for name in "${expected[@]}"; do
  cut -f1 "$list" | grep -qxF -- "$name" || die "Missing package $name"
done

# Clean directory and config so nothing from an artifact can redirect the registry.
printf 'registry=https://registry.npmjs.org/\n' > "$RUNNER_TEMP/npmrc"
export NPM_CONFIG_USERCONFIG="$RUNNER_TEMP/npmrc"
flags=(--access public --ignore-scripts --provenance)

publish_one() {
  local name=$1 file=$2 work local_integrity remote_integrity attempt
  work=$(mktemp -d)
  local_integrity="sha512-$(openssl dgst -sha512 -binary "$file" | base64 | tr -d '\r\n')"
  (
    trap 'rm -rf "$work"' EXIT
    cd "$work"
    for attempt in 1 2 3; do
      if npm view --prefer-online "$name@$THERMITE_VERSION" version > /dev/null 2>&1; then
        remote_integrity=$(npm view --prefer-online "$name@$THERMITE_VERSION" dist.integrity 2>/dev/null | tr -d ' \t\r\n')
        [ "$remote_integrity" = "$local_integrity" ] ||
          die "$name@$THERMITE_VERSION already published with mismatched integrity (remote=${remote_integrity:-missing}, local=$local_integrity)"
        echo "already published $name@$THERMITE_VERSION (integrity verified)"
        exit 0
      fi
      if npm publish "$file" --cache "$work/cache" "${flags[@]}"; then
        exit 0
      fi
      [ "$attempt" -lt 3 ] || exit 1
      echo "::warning::npm publish attempt $attempt failed for $name@$THERMITE_VERSION; retrying" >&2
      sleep $((attempt * 5))
    done
  )
}

platform_names=(
  "@anomaly/thermite-linux-x64"
  "@anomaly/thermite-linux-arm64"
  "@anomaly/thermite-darwin-arm64"
)

for name in "${platform_names[@]}"; do
  file=$(awk -F'\t' -v n="$name" '$1 == n { print $2 }' "$list")
  publish_one "$name" "$file"
done

# Wait for every platform package to resolve on the registry before publishing
# @anomaly/thermite so installs never race an unindexed optionalDependency.
for name in "${platform_names[@]}"; do
  for attempt in $(seq 1 60); do
    if [ "$(npm view --prefer-online "$name@$THERMITE_VERSION" version 2>/dev/null | tr -d ' \t\r\n')" = "$THERMITE_VERSION" ]; then
      break
    fi
    [ "$attempt" -lt 60 ] || die "$name@$THERMITE_VERSION did not appear in the npm registry"
    echo "waiting for $name@$THERMITE_VERSION on npm..."
    sleep 10
  done
done

wrapper_file=$(awk -F'\t' '$1 == "@anomaly/thermite" { print $2 }' "$list")
publish_one "@anomaly/thermite" "$wrapper_file"
