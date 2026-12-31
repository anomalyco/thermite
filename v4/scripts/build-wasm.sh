#!/usr/bin/env bash
# Build a Thermite v4 WebAssembly guest (program or plugin driver) in an isolated
# staged workspace targeting `wasm32-unknown-unknown` (thermite_abi = 1).
#
#   v4/scripts/build-wasm.sh <guest-dir> [-o <out.wasm>] [--kind program|driver] [--dev|--release] [--dep <dir>]...
#
# Guests only need `deps: [Dep { name: "tm" }]` (no `ffi`, no `@export`).
# Unless the guest exports `tm_abi_version` itself, this script generates a thin
# `entry` package exporting `tm_abi_version` and `tm_run`:
#   - program: wraps `pub fn plan()` / `pub fn plan(input: std.json.Value)`
#     (returning `std.json.Value` or `()`) in `tm.wasm.PlanLive`.
#   - driver: wraps `pub fn handle(req: std.json.Value) -> std.json.Value`
#     (or `pub fn run(req: std.json.Value) -> std.json.Value`) in `tm.wasm.DriverLive`.
set -euo pipefail

usage() {
  echo "usage: build-wasm.sh <guest-dir> [-o <out.wasm>] [--kind program|driver] [--dev|--release] [--dep <dir>]..." >&2
}

V4_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$V4_ROOT/.." && pwd)"
CALLER_PWD="$(pwd)"

GUEST_ARG=""
OUT_ARG=""
KIND=""
PROFILE_FLAG="--release"
EXTRA_DEPS=()

while [ $# -gt 0 ]; do
  case "$1" in
    -o)
      [ $# -ge 2 ] || { echo "build-wasm.sh: -o requires a path" >&2; exit 2; }
      OUT_ARG="$2"
      shift 2
      ;;
    --kind)
      [ $# -ge 2 ] || { echo "build-wasm.sh: --kind requires program or driver" >&2; exit 2; }
      case "$2" in
        program|driver) KIND="$2" ;;
        *) echo "build-wasm.sh: invalid --kind: $2" >&2; exit 2 ;;
      esac
      shift 2
      ;;
    --dep)
      [ $# -ge 2 ] || { echo "build-wasm.sh: --dep requires a directory" >&2; exit 2; }
      EXTRA_DEPS+=("$2")
      shift 2
      ;;
    --dev)
      PROFILE_FLAG="--dev"
      shift
      ;;
    --release)
      PROFILE_FLAG="--release"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "build-wasm.sh: unknown option: $1" >&2
      usage
      exit 2
      ;;
    *)
      if [ -n "$GUEST_ARG" ]; then
        echo "build-wasm.sh: unexpected extra argument: $1" >&2
        usage
        exit 2
      fi
      GUEST_ARG="$1"
      shift
      ;;
  esac
done

if [ -z "$GUEST_ARG" ]; then
  usage
  exit 2
fi

if [ ! -d "$GUEST_ARG" ]; then
  echo "build-wasm.sh: guest directory not found: $GUEST_ARG" >&2
  exit 1
fi
GUEST_DIR="$(cd "$GUEST_ARG" && pwd)"

HAS_GUEST_PKG=1
if [ ! -f "$GUEST_DIR/package.blood" ]; then
  HAS_GUEST_PKG=0
fi

if [ -z "$OUT_ARG" ]; then
  OUT="$GUEST_DIR/guest.wasm"
else
  case "$OUT_ARG" in
    /*) OUT="$OUT_ARG" ;;
    *)  OUT="$CALLER_PWD/$OUT_ARG" ;;
  esac
fi

BLOOD="${BLOOD:-$(command -v blood || true)}"
if [ -z "$BLOOD" ] || [ ! -x "$BLOOD" ]; then
  echo "build-wasm.sh: blood compiler not found on PATH (or set BLOOD=...)" >&2
  exit 1
fi

# Never stage build output in /tmp (tmpfs on romulus); default under repo target/.
STAGE_BASE="${TMPDIR:-$REPO_ROOT/target/tmp-wasm}"
case "$STAGE_BASE" in
  /tmp|/tmp/*) STAGE_BASE="$REPO_ROOT/target/tmp-wasm" ;;
esac
mkdir -p "$STAGE_BASE"
export TMPDIR="$STAGE_BASE"
export BLOOD_TOOLCHAIN="${BLOOD_TOOLCHAIN:-local}"

if [ "$HAS_GUEST_PKG" -eq 1 ]; then
  PKG_NAME="$(sed -n 's/^[[:space:]]*name:[[:space:]]*"\([^"]*\)".*/\1/p' "$GUEST_DIR/package.blood" | head -n 1)"
  if [ -z "$PKG_NAME" ]; then
    echo "build-wasm.sh: could not read package name from $GUEST_DIR/package.blood" >&2
    exit 1
  fi
else
  PKG_NAME="guest_stack"
fi

STAGE="$(mktemp -d "$STAGE_BASE/tm-wasm-build.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

copy_blood_tree() {
  local src_dir="$1"
  local dst_dir="$2"
  local rel file
  mkdir -p "$dst_dir"
  while IFS= read -r file; do
    rel="${file#"$src_dir"/}"
    mkdir -p "$dst_dir/$(dirname "$rel")"
    cp "$file" "$dst_dir/$rel"
  done < <(find "$src_dir" \( -name .blood -o -name .build -o -name target -o -name tests \) -prune -o -name '*.blood' ! -name '*_tests.blood' -type f -print)
}

copy_blood_tree "$V4_ROOT/sdk" "$STAGE/sdk"
# fake.blood only provides unit-test layers (and is the only v4 file using std.sync).
rm -f "$STAGE/sdk/fake.blood"
copy_blood_tree "$V4_ROOT/sdk-wasm" "$STAGE/sdk-wasm"
copy_blood_tree "$GUEST_DIR" "$STAGE/guest"

MEMBERS=("\"sdk\"" "\"sdk-wasm\"" "\"guest\"")
DEP_NAMES=()
DEP_IDX=0
for dep_dir in "${EXTRA_DEPS[@]}"; do
  if [ ! -d "$dep_dir" ]; then
    echo "build-wasm.sh: --dep directory not found: $dep_dir" >&2
    exit 1
  fi
  dep_abs="$(cd "$dep_dir" && pwd)"
  dep_slot="dep$DEP_IDX"
  copy_blood_tree "$dep_abs" "$STAGE/$dep_slot"
  if [ ! -f "$STAGE/$dep_slot/package.blood" ]; then
    dep_pkg="$(basename "$dep_abs")"
    cat > "$STAGE/$dep_slot/package.blood" <<EOF
Package {
    name: "$dep_pkg"
    caps: []
    deps: [
        Dep { name: "tm" }
    ]
}
EOF
  else
    dep_pkg="$(sed -n 's/^[[:space:]]*name:[[:space:]]*"\([^"]*\)".*/\1/p' "$STAGE/$dep_slot/package.blood" | head -n 1)"
  fi
  DEP_NAMES+=("$dep_pkg")
  MEMBERS+=("\"$dep_slot\"")
  DEP_IDX=$((DEP_IDX + 1))
done

if [ "$HAS_GUEST_PKG" -eq 0 ]; then
  {
    echo "Package {"
    echo "    name: \"$PKG_NAME\""
    echo "    caps: []"
    echo "    deps: ["
    echo "        Dep { name: \"tm\" }"
    for dn in "${DEP_NAMES[@]}"; do
      echo "        Dep { name: \"$dn\" }"
    done
    echo "    ]"
    echo "}"
  } > "$STAGE/guest/package.blood"
fi

if find "$STAGE" -name 'package.blood' -type f -exec grep -q '"tm\.kit"' {} +; then
  copy_blood_tree "$V4_ROOT/kit" "$STAGE/kit"
  MEMBERS+=("\"kit\"")
fi

GUEST_SRCS=()
while IFS= read -r f; do
  GUEST_SRCS+=("$f")
done < <(find "$STAGE/guest" -name '*.blood' ! -name 'package.blood' ! -name 'workspace.blood' -type f | sort)

if [ "${#GUEST_SRCS[@]}" -eq 0 ]; then
  echo "build-wasm.sh: no .blood source files found in $GUEST_DIR" >&2
  exit 1
fi

has_raw_export() {
  grep -qE '@export\([[:space:]]*"tm_abi_version"[[:space:]]*\)' "${GUEST_SRCS[@]}"
}

# Print the header (up to the opening `{` of the body) for `pub fn <name>(`.
fn_header() {
  local name="$1"
  awk -v fn="$name" '
    BEGIN { in_fn = 0; buf = "" }
    !in_fn && $0 ~ "^[[:space:]]*pub[[:space:]]+fn[[:space:]]+" fn "\\(" { in_fn = 1 }
    in_fn {
      buf = buf " " $0
      tmp = buf
      gsub(/needs[[:space:]]*\{[^}]*\}/, "", tmp)
      gsub(/fails[[:space:]]*\{[^}]*\}/, "", tmp)
      if (tmp ~ /\)[^{]*\{/) {
        print buf
        exit 0
      }
    }
  ' "${GUEST_SRCS[@]}"
}

# Extract comma-separated error types from `fails { ... }`.
extract_fails() {
  printf '%s' "$1" | sed -n 's/.*fails[[:space:]]*{\([^}]*\)}.*/\1/p' | tr ',' '\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | grep -v '^$' || true
}

build_catch_arms() {
  local hdr="$1"
  local label="$2"
  local arms=""
  local has_other=0
  local err
  while IFS= read -r err; do
    [ -n "$err" ] || continue
    case "$err" in
      tm.Cut|Cut)
        arms="${arms}            tm.Cut { id, why } => tm.wasm.write_cut(tm.Cut { id, why }),
"
        ;;
      tm.Wait|Wait)
        arms="${arms}            tm.Wait { id } => tm.wasm.write_wait(tm.Wait { id }),
"
        ;;
      tm.PlanError|PlanError)
        arms="${arms}            tm.PlanError { code, message, fix } => tm.wasm.write_plan_error(tm.PlanError { code, message, fix }),
"
        ;;
      tm.DriverError|DriverError)
        arms="${arms}            tm.DriverError { code, tag, message, fix, transient } => tm.wasm.write_driver_error(tm.DriverError { code, tag, message, fix, transient }),
"
        ;;
      tm.JsonError|JsonError)
        arms="${arms}            tm.JsonError { message } => tm.wasm.write_error(\"json_error\", message, .None),
"
        ;;
      *)
        has_other=1
        ;;
    esac
  done < <(extract_fails "$hdr")
  if [ "$has_other" -eq 1 ]; then
    arms="${arms}            _ => tm.wasm.write_error(\"guest_error\", \"$label failed\", .None),
"
  fi
  printf '%s' "$arms"
}

join_members() {
  local IFS=", "
  echo "${MEMBERS[*]}"
}

TARGET_PKG="$PKG_NAME"

if has_raw_export; then
  cat > "$STAGE/workspace.blood" <<EOF
Workspace {
    members: [$(join_members)]
}
EOF
else
  NS_FILE=""
  for cand in "$STAGE/guest/thermite.blood" "$STAGE/guest/driver.blood" "$STAGE/guest/plugin.blood" "$STAGE/guest/main.blood"; do
    if [ -f "$cand" ]; then
      NS_FILE="$cand"
      break
    fi
  done
  if [ -z "$NS_FILE" ]; then
    NS_FILE="${GUEST_SRCS[0]}"
  fi
  NS="$(sed -n 's/^[[:space:]]*namespace[[:space:]][[:space:]]*\([A-Za-z0-9_.]*\).*/\1/p' "$NS_FILE" | head -n 1)"
  if [ -z "$NS" ]; then
    NS="$(sed -n 's/^[[:space:]]*namespace[[:space:]][[:space:]]*\([A-Za-z0-9_.]*\).*/\1/p' "${GUEST_SRCS[@]}" | head -n 1)"
  fi
  if [ -z "$NS" ]; then
    echo "build-wasm.sh: could not find a namespace declaration in $GUEST_DIR" >&2
    exit 1
  fi

  PLAN_HDR="$(fn_header plan)"
  HANDLE_HDR="$(fn_header handle)"
  RUN_HDR="$(fn_header run)"

  if [ -z "$KIND" ]; then
    if [ -n "$HANDLE_HDR" ] && [ ! -f "$STAGE/guest/thermite.blood" ]; then
      KIND="driver"
    elif [ -n "$PLAN_HDR" ]; then
      KIND="program"
    elif [ -n "$HANDLE_HDR" ]; then
      KIND="driver"
    elif [ -f "$STAGE/guest/thermite.blood" ] && [ -n "$RUN_HDR" ]; then
      KIND="program"
    elif [ -n "$RUN_HDR" ]; then
      KIND="driver"
    else
      echo "build-wasm.sh: $NS must define pub fn plan (program) or pub fn handle (driver)" >&2
      exit 1
    fi
  fi

  if [ "$KIND" = "program" ]; then
    if [ -n "$PLAN_HDR" ]; then
      ENTRY_FN="plan"
      ENTRY_HDR="$PLAN_HDR"
    elif [ -n "$RUN_HDR" ]; then
      ENTRY_FN="run"
      ENTRY_HDR="$RUN_HDR"
    else
      echo "build-wasm.sh: program $NS must define pub fn plan (or pub fn run)" >&2
      exit 1
    fi
    LIVE_LAYER="tm.wasm.PlanLive"
  else
    if [ -n "$HANDLE_HDR" ]; then
      ENTRY_FN="handle"
      ENTRY_HDR="$HANDLE_HDR"
    elif [ -n "$RUN_HDR" ]; then
      ENTRY_FN="run"
      ENTRY_HDR="$RUN_HDR"
    else
      echo "build-wasm.sh: driver $NS must define pub fn handle (or pub fn run)" >&2
      exit 1
    fi
    LIVE_LAYER="tm.wasm.DriverLive"
  fi

  TAKES_INPUT=1
  if printf '%s' "$ENTRY_HDR" | grep -qE "pub[[:space:]]+fn[[:space:]]+${ENTRY_FN}\\([[:space:]]*\\)"; then
    TAKES_INPUT=0
  fi

  RETURNS_VALUE=0
  if printf '%s' "$ENTRY_HDR" | grep -qE '\)[[:space:]]*->[[:space:]]*std\.json\.Value'; then
    RETURNS_VALUE=1
  fi

  CATCH_ARMS="$(build_catch_arms "$ENTRY_HDR" "$NS.$ENTRY_FN")"

  if [ "$TAKES_INPUT" -eq 1 ]; then
    READ_INPUT_CODE='    let input = match tm.wasm.read_input(input_len) {
        .Ok(v) => v,
        .Err(e) => return tm.wasm.write_plan_error(e),
    }'
    CALL_ARGS="input"
  else
    READ_INPUT_CODE='    let _ = input_len'
    CALL_ARGS=""
  fi

  if [ -n "$CATCH_ARMS" ]; then
    if [ "$RETURNS_VALUE" -eq 1 ]; then
      CALL_BODY="        try {
            let out = $NS.$ENTRY_FN($CALL_ARGS)?
            tm.wasm.write_ok(out)
        } catch {
$CATCH_ARMS        }"
    else
      CALL_BODY="        try {
            $NS.$ENTRY_FN($CALL_ARGS)?
            tm.wasm.write_ok(tm.json_obj([]))
        } catch {
$CATCH_ARMS        }"
    fi
  else
    if [ "$RETURNS_VALUE" -eq 1 ]; then
      CALL_BODY="        let out = $NS.$ENTRY_FN($CALL_ARGS)
        tm.wasm.write_ok(out)"
    else
      CALL_BODY="        $NS.$ENTRY_FN($CALL_ARGS)
        tm.wasm.write_ok(tm.json_obj([]))"
    fi
  fi

  mkdir -p "$STAGE/entry"
  MEMBERS+=("\"entry\"")
  cat > "$STAGE/workspace.blood" <<EOF
Workspace {
    members: [$(join_members)]
}
EOF
  cat > "$STAGE/entry/package.blood" <<EOF
Package {
    name: "tm-wasm-entry"
    caps: []
    deps: [
        Dep { name: "tm" }
        Dep { name: "tm.wasm", allow_ffi: true }
        Dep { name: "$PKG_NAME" }
    ]
    ffi: .Some { value: Ffi {
        symbols: ["tm_*"]
        common: Link {
            ld_flags: ["--allow-undefined", "--export-memory"]
        }
    } }
}
EOF
  cat > "$STAGE/entry/entry.blood" <<EOF
/// Generated Thermite ABI v1 WebAssembly entry shim for \`$NS.$ENTRY_FN\` ($KIND).
namespace tm_wasm_entry

@export("tm_abi_version")
pub fn tm_abi_version() -> u32 {
    tm.ABI_VERSION
}

@export("tm_run")
pub fn tm_run(input_len: u32) -> u32 needs { tm.wasm.HostAbi } {
$READ_INPUT_CODE
    provide { $LIVE_LAYER } {
$CALL_BODY
    }
}
EOF
  TARGET_PKG="tm-wasm-entry"
fi

mkdir -p "$(dirname "$OUT")"
cd "$STAGE"
env -u BLOOD_CPU "$BLOOD" --db "$STAGE/.blood/store" build "$TARGET_PKG" \
  --target wasm32-unknown-unknown --emit cdylib -o "$OUT" "$PROFILE_FLAG"