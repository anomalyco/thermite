#!/usr/bin/env bash
# Full repeatable Thermite v4 integration & E2E suite.
# Writes all generated bindings, compiler stores, and compiled .wasm artifacts
# under $TMPDIR (defaulting to <repo>/target/tmp-int; never /tmp).
set -euo pipefail

V4_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$V4_ROOT/.." && pwd)"

TOOLCHAIN_BIN="$REPO_ROOT/target/toolchains/5e39bf1df33b6f948a10ad29dc8060682bf0233d"
if [ -x "$TOOLCHAIN_BIN/blood" ]; then
  export PATH="$TOOLCHAIN_BIN:$PATH"
fi

export TMPDIR="${TMPDIR:-$REPO_ROOT/target/tmp-int}"
case "$TMPDIR" in
  /tmp|/tmp/*) export TMPDIR="$REPO_ROOT/target/tmp-int" ;;
esac
export BLOOD_JOBS="${BLOOD_JOBS:-1}"
export BLOOD_THREADS="${BLOOD_THREADS:-2}"
export BLOOD_TOOLCHAIN="${BLOOD_TOOLCHAIN:-local}"

BIN_DIR="$TMPDIR/bin"
GEN_DIR="$TMPDIR/gen"
WASM_DIR="$TMPDIR/wasm"
mkdir -p "$BIN_DIR" "$GEN_DIR" "$WASM_DIR"

echo "==> 1. v4/sdk + v4/plugins (shared real v4/sdk, zero stubs)"
(cd "$V4_ROOT" && blood --db "$TMPDIR/db-v4" check && blood --db "$TMPDIR/db-v4" test)

echo "==> 2. negative check: bare \"Bearer \$secret\" must fail blood check"
BAD_STAGE="$(mktemp -d "$TMPDIR/tm-bad-secret.XXXXXX")"
trap 'rm -rf "$BAD_STAGE"' EXIT
mkdir -p "$BAD_STAGE/sdk" "$BAD_STAGE/bad"
cp "$V4_ROOT/sdk/"*.blood "$BAD_STAGE/sdk/"
rm -f "$BAD_STAGE/sdk/"*_tests.blood
cp "$V4_ROOT/examples/smoke/bad-secret/"*.blood "$BAD_STAGE/bad/"
cat > "$BAD_STAGE/workspace.blood" <<'EOF'
Workspace {
    members: ["sdk", "bad"]
}
EOF
set +e
BAD_OUT="$(cd "$BAD_STAGE" && blood --db "$BAD_STAGE/.blood/store" check 2>&1)"
BAD_RC=$?
set -e
if [ "$BAD_RC" -eq 0 ]; then
  echo "ERROR: bad-secret unexpectedly passed blood check!" >&2
  exit 1
fi
echo "OK: bad-secret rejected (exit $BAD_RC)"

echo "==> 3. v4/codegen tests + build codegen_cli + generate cloudflare & aws bindings"
(cd "$V4_ROOT/codegen" && blood --db "$TMPDIR/db-codegen" test)
(cd "$V4_ROOT/codegen" && blood --db "$TMPDIR/db-codegen" build codegen_cli -o "$BIN_DIR/codegen_cli" --dev)
rm -rf "$GEN_DIR/cloudflare" "$GEN_DIR/aws"
"$BIN_DIR/codegen_cli" --plugin-dir "$REPO_ROOT/plugins/cloudflare" --out "$GEN_DIR" --services workers,zones,r2,dns
"$BIN_DIR/codegen_cli" --plugin-dir "$REPO_ROOT/plugins/aws" --out "$GEN_DIR" --services s3,secretsmanager,acm

echo "==> 4. build smoke program & driver to .wasm"
"$V4_ROOT/scripts/build-wasm.sh" "$V4_ROOT/examples/smoke/program" -o "$WASM_DIR/smoke-program.wasm" --kind program
"$V4_ROOT/scripts/build-wasm.sh" "$V4_ROOT/examples/smoke/driver" -o "$WASM_DIR/smoke-driver.wasm" --kind driver

echo "==> 5. build all 5 built-in plugins to .wasm"
for p in random file http command build; do
  "$V4_ROOT/scripts/build-wasm.sh" "$V4_ROOT/plugins/$p" -o "$WASM_DIR/plugin-$p.wasm" --kind driver
done

echo "==> 6. build shop & thorn-cache examples against generated bindings to .wasm"
"$V4_ROOT/scripts/build-wasm.sh" "$V4_ROOT/examples/shop" \
  --dep "$GEN_DIR/cloudflare" --dep "$GEN_DIR/aws" \
  -o "$WASM_DIR/shop.wasm" --kind program
"$V4_ROOT/scripts/build-wasm.sh" "$V4_ROOT/examples/thorn-cache" \
  --dep "$GEN_DIR/cloudflare" \
  -o "$WASM_DIR/thorn-cache.wasm" --kind program

echo "==> 7. compiled .wasm sizes (bytes)"
for f in \
  smoke-program.wasm smoke-driver.wasm \
  plugin-random.wasm plugin-file.wasm plugin-http.wasm plugin-command.wasm plugin-build.wasm \
  shop.wasm thorn-cache.wasm; do
  printf "  %-22s %10d bytes\n" "$f" "$(wc -c < "$WASM_DIR/$f")"
done

echo "==> 8. v4/host (wasmhost) unit + bwasm E2E tests"
# Scope to tm.host so bwasm's own --release-only threaded-dispatch tests are not run in --dev mode.
(cd "$V4_ROOT/host" && TM_E2E_WASM_DIR="$WASM_DIR" blood --db "$TMPDIR/db-host" test tm.host)

echo "ALL V4 E2E CHECKS PASSED"