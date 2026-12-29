#!/usr/bin/env bash
# End-to-end verification for Thermite v4 Guest SDK, Wasm ABI v1 shim, and smoke guests.
set -euo pipefail

SMOKE_DIR="$(cd "$(dirname "$0")" && pwd)"
V4_ROOT="$(cd "$SMOKE_DIR/../.." && pwd)"
REPO_ROOT="$(cd "$V4_ROOT/.." && pwd)"

export TMPDIR="${TMPDIR:-$REPO_ROOT/target/tmp-t2}"
case "$TMPDIR" in
  /tmp|/tmp/*) export TMPDIR="$REPO_ROOT/target/tmp-t2" ;;
esac
mkdir -p "$TMPDIR"
export BLOOD_JOBS="${BLOOD_JOBS:-1}"
export BLOOD_THREADS="${BLOOD_THREADS:-2}"
export BLOOD_TOOLCHAIN="${BLOOD_TOOLCHAIN:-local}"

OUT_DIR="$TMPDIR/smoke-out"
mkdir -p "$OUT_DIR"

echo "==> 1. blood test (v4/sdk)"
(cd "$V4_ROOT/sdk" && blood --db "$TMPDIR/sdk-store" test)

echo "==> 2. negative check: bare \"Bearer \$secret\" must fail blood check"
BAD_STAGE="$(mktemp -d "$TMPDIR/tm-bad-secret.XXXXXX")"
trap 'rm -rf "$BAD_STAGE"' EXIT
mkdir -p "$BAD_STAGE/sdk" "$BAD_STAGE/bad"
cp "$V4_ROOT/sdk/"*.blood "$BAD_STAGE/sdk/"
rm -f "$BAD_STAGE/sdk/"*_tests.blood
cp "$SMOKE_DIR/bad-secret/"*.blood "$BAD_STAGE/bad/"
cat > "$BAD_STAGE/workspace.blood" <<'EOF'
Workspace {
    members: ["sdk", "bad"]
}
EOF
set +e
BAD_OUT="$(cd "$BAD_STAGE" && blood --db "$BAD_STAGE/.blood/store" check 2>&1)"
BAD_RC=$?
set -e
echo "$BAD_OUT"
if [ "$BAD_RC" -eq 0 ]; then
  echo "ERROR: bad-secret unexpectedly passed blood check!" >&2
  exit 1
fi
echo "OK: bad-secret rejected (exit $BAD_RC)"

echo "==> 3. build smoke program to wasm32-unknown-unknown"
"$V4_ROOT/scripts/build-wasm.sh" "$SMOKE_DIR/program" -o "$OUT_DIR/program.wasm" --kind program
ls -lh "$OUT_DIR/program.wasm"

echo "==> 4. build smoke driver to wasm32-unknown-unknown"
"$V4_ROOT/scripts/build-wasm.sh" "$SMOKE_DIR/driver" -o "$OUT_DIR/driver.wasm" --kind driver
ls -lh "$OUT_DIR/driver.wasm"

echo "==> 5. inspect exports/imports and execute against mock ABI v1 host in Node"
node - "$OUT_DIR/program.wasm" "$OUT_DIR/driver.wasm" <<'NODE'
const fs = require("fs");
const assert = require("assert");

const [progPath, drvPath] = process.argv.slice(2);
const enc = new TextEncoder();
const dec = new TextDecoder();

function inspect(label, path) {
  const bytes = fs.readFileSync(path);
  const mod = new WebAssembly.Module(bytes);
  const exports = WebAssembly.Module.exports(mod);
  const imports = WebAssembly.Module.imports(mod);
  console.log(`\n[${label}] ${bytes.length} bytes`);
  console.log("  exports:", JSON.stringify(exports));
  console.log("  imports:", JSON.stringify(imports));
  assert(exports.some(e => e.name === "tm_abi_version" && e.kind === "function"), "missing tm_abi_version");
  assert(exports.some(e => e.name === "tm_run" && e.kind === "function"), "missing tm_run");
  assert(exports.some(e => e.name === "memory" && e.kind === "memory"), "missing memory");
  const allowed = new Set(["tm_input_read", "tm_output_write", "tm_host_call", "tm_reply_read"]);
  for (const imp of imports) {
    assert.strictEqual(imp.module, "env", `unexpected import module: ${imp.module}.${imp.name}`);
    assert(allowed.has(imp.name), `unexpected import: ${imp.module}.${imp.name}`);
  }
  return mod;
}

async function runGuest(mod, inputObj, handler) {
  const inputBytes = inputObj === null ? new Uint8Array(0) : enc.encode(JSON.stringify(inputObj));
  let outputBytes = new Uint8Array(0);
  let replyBytes = new Uint8Array(0);
  let inst;
  const calls = [];
  const env = {
    tm_input_read(ptr, len) {
      const n = Math.min(len, inputBytes.length);
      new Uint8Array(inst.exports.memory.buffer, ptr, n).set(inputBytes.subarray(0, n));
      return n;
    },
    tm_output_write(ptr, len) {
      outputBytes = new Uint8Array(inst.exports.memory.buffer, ptr, len).slice();
      return 0;
    },
    tm_host_call(op, reqPtr, reqLen) {
      const reqStr = dec.decode(new Uint8Array(inst.exports.memory.buffer, reqPtr, reqLen));
      const req = JSON.parse(reqStr);
      calls.push({ op, req });
      const reply = handler(op, req);
      replyBytes = enc.encode(JSON.stringify(reply));
      return replyBytes.length;
    },
    tm_reply_read(ptr, len) {
      const n = Math.min(len, replyBytes.length);
      new Uint8Array(inst.exports.memory.buffer, ptr, n).set(replyBytes.subarray(0, n));
      return n;
    },
  };
  inst = await WebAssembly.instantiate(mod, { env });
  if (typeof inst.exports.__wasm_call_ctors === "function") {
    inst.exports.__wasm_call_ctors();
  }
  const abi = inst.exports.tm_abi_version() >>> 0;
  assert.strictEqual(abi, 1, `expected abi 1, got ${abi}`);
  const status = inst.exports.tm_run(inputBytes.length) >>> 0;
  const output = outputBytes.length ? JSON.parse(dec.decode(outputBytes)) : null;
  return { abi, status, output, calls };
}

(async () => {
  const progMod = inspect("program", progPath);
  const drvMod = inspect("driver", drvPath);

  let nextId = 10;
  const progRes = await runGuest(progMod, {}, (op, req) => {
    if (op === 1) return { ok: "prod" };
    if (op === 2) return { ok: "aws#1" };
    if (op === 3) {
      if (req.type === "Bucket") return { ok: { key: "aws#1:Bucket:assets", outputs: { domain: { "$ref": 1 }, arn: { "$ref": 2 } } } };
      if (req.type === "Db") return { ok: { key: "aws#1:Db:main", outputs: { endpoint: { "$ref": 3 } } } };
      return { ok: { key: `aws#1:${req.type}:${req.id}`, outputs: {} } };
    }
    if (op === 6) return { ok: ++nextId };
    if (op === 7) return { cut: { id: req.id, why: "db endpoint pending" } };
    if (op === 8 || op === 9) return { ok: null };
    if (op === 10 || op === 11 || op === 12) return { ok: { "$secret": ++nextId } };
    return { err: { code: "unexpected_op", message: `op ${op}` } };
  });
  console.log("\n[program run]", JSON.stringify({ status: progRes.status, output: progRes.output, ops: progRes.calls.map(c => c.op) }));
  assert.strictEqual(progRes.status, 0);
  assert.strictEqual(progRes.output.stage, "prod");
  assert(progRes.calls.some(c => c.op === 9 && c.req.cut === true), "expected COMPONENT_EXIT(cut: true)");
  assert(progRes.calls.some(c => c.op === 3 && c.req.type === "Policy"), "expected Policy declared after cut component");

  const drvOk = await runGuest(drvMod, { action: "create" }, (op, req) => {
    if (op === 106) return { ok: 1700000000123 };
    if (op === 102) return { ok: "abc123" };
    if (op === 104) return req.secret ? { ok: { "$secret": 99 } } : { ok: "https://example.test/create" };
    if (op === 101) return { ok: { status: 200, headers: [["content-type", "application/json"]], body: "ok" } };
    return { err: { code: "unexpected_op", message: `op ${op}` } };
  });
  console.log("[driver ok]", JSON.stringify({ status: drvOk.status, output: drvOk.output, ops: drvOk.calls.map(c => c.op) }));
  assert.strictEqual(drvOk.status, 0);
  assert.strictEqual(drvOk.output.status, 200);
  assert.strictEqual(drvOk.output.digest, "abc123");

  const drvErr = await runGuest(drvMod, { action: "fail" }, () => ({ ok: null }));
  console.log("[driver err]", JSON.stringify({ status: drvErr.status, output: drvErr.output }));
  assert.strictEqual(drvErr.status, 3);
  assert.strictEqual(drvErr.output.code, "smoke_boom");

  console.log("\nALL SMOKE CHECKS PASSED");
})();
NODE