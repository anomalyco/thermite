#!/usr/bin/env bash
# Pack a standalone, zero-Clang Blood Wasm toolchain bundle and optionally
# embed it as a TMTB0001 trailer on a thermite binary.
#
# Usage:
#   pack-toolchain.sh pack \
#     --blood-dir <dir> --bb <path> --bbtool <path> --bld <path> \
#     --target <linux-x64|linux-arm64|macos-arm64> --out <archive.tar.zst> \
#     [--blood-commit <sha>] [--bb-commit <sha>] [--bld-commit <sha>] \
#     [--no-wasm-proofs] [--no-builtins] [--gzip]
#
#   pack-toolchain.sh embed \
#     --bin <thermite> --archive <archive.tar.zst> --out <thermite-standalone>
#
# Note on macOS codesign: appending a TMTB0001 trailer after signing invalidates
# the Mach-O code signature. On macOS, distribute a sidecar
# `thermite-toolchain.tar.zst` next to the signed `thermite` binary (or embed
# before signing via `-sectcreate`).
set -euo pipefail
export LC_ALL=C

WORK_DIR=""
cleanup() {
  if [ -n "$WORK_DIR" ] && [ -d "$WORK_DIR" ]; then
    rm -rf "$WORK_DIR"
  fi
}
trap cleanup EXIT

die() {
  printf 'pack-toolchain.sh: %s\n' "$*" >&2
  exit 1
}

usage() {
  sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    die "need sha256sum or shasum"
  fi
}

sha256_stdin() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 | awk '{print $1}'
  else
    die "need sha256sum or shasum"
  fi
}

# Canonical SHA-256 of a built-in v4 plugin's sources (sdk, sdk-wasm, kit,
# plugins/<name>), matching thermite.builtin_wasm_source_digest in
# blood/thermite/wasm_stage.blood.
builtin_src_digest() {
  local v4_root="$1" name="$2"
  {
    printf 'thermite-builtin-src-v1\nabi:1\nprofile:dev\nname:%s\n' "$name"
    local rel full size
    while IFS= read -r rel; do
      [ -n "$rel" ] || continue
      full="$v4_root/$rel"
      size="$(wc -c < "$full" | tr -d '[:space:]')"
      printf '%s\n%s\n' "$rel" "$size"
      cat "$full"
      printf '\n'
    done < <(
      (
        cd "$v4_root"
        find sdk sdk-wasm kit "plugins/$name" \
          \( -name '.*' -o -name target -o -name node_modules -o -name tests \) -prune \
          -o -name '*.blood' ! -name '*_tests.blood' ! -path 'sdk/fake.blood' -type f -print
      ) | LC_ALL=C sort
    )
  } | sha256_stdin
}

json_escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

cmd_pack() {
  local blood_dir="" bb="" bbtool="" bld="" target="" out=""
  local blood_commit="" bb_commit="" bld_commit=""
  local wasm_proofs=1 pack_builtins=1 force_gzip=0

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --blood-dir) [ "$#" -ge 2 ] || die "$1 needs a value"; blood_dir="$2"; shift 2 ;;
      --bb) [ "$#" -ge 2 ] || die "$1 needs a value"; bb="$2"; shift 2 ;;
      --bbtool) [ "$#" -ge 2 ] || die "$1 needs a value"; bbtool="$2"; shift 2 ;;
      --bld) [ "$#" -ge 2 ] || die "$1 needs a value"; bld="$2"; shift 2 ;;
      --target) [ "$#" -ge 2 ] || die "$1 needs a value"; target="$2"; shift 2 ;;
      --out) [ "$#" -ge 2 ] || die "$1 needs a value"; out="$2"; shift 2 ;;
      --blood-commit) [ "$#" -ge 2 ] || die "$1 needs a value"; blood_commit="$2"; shift 2 ;;
      --bb-commit) [ "$#" -ge 2 ] || die "$1 needs a value"; bb_commit="$2"; shift 2 ;;
      --bld-commit) [ "$#" -ge 2 ] || die "$1 needs a value"; bld_commit="$2"; shift 2 ;;
      --no-wasm-proofs) wasm_proofs=0; shift ;;
      --no-builtins) pack_builtins=0; shift ;;
      --gzip) force_gzip=1; shift ;;
      -h|--help) usage; exit 0 ;;
      *) die "unknown pack flag: $1" ;;
    esac
  done

  [ -n "$blood_dir" ] || die "missing --blood-dir"
  [ -n "$bb" ] || die "missing --bb"
  [ -n "$bbtool" ] || die "missing --bbtool"
  [ -n "$bld" ] || die "missing --bld"
  [ -n "$target" ] || die "missing --target"
  [ -n "$out" ] || die "missing --out"

  local host_triple=""
  case "$target" in
    linux-x64) host_triple="x86_64-pc-linux-gnu" ;;
    linux-arm64) host_triple="aarch64-unknown-linux-gnu" ;;
    macos-arm64) host_triple="arm64-apple-darwin" ;;
    *) die "unsupported --target '$target' (expected linux-x64, linux-arm64, or macos-arm64)" ;;
  esac

  [ -f "$blood_dir/blood" ] || die "missing $blood_dir/blood"
  [ -f "$blood_dir/std-store/sysroot.k2" ] || die "missing $blood_dir/std-store/sysroot.k2"
  [ -f "$bb" ] || die "missing --bb file: $bb"
  [ -f "$bbtool" ] || die "missing --bbtool file: $bbtool"
  [ -f "$bld" ] || die "missing --bld file: $bld"

  local out_dir
  out_dir="$(dirname "$out")"
  mkdir -p "$out_dir"
  out_dir="$(cd "$out_dir" && pwd)"
  local out_abs="$out_dir/$(basename "$out")"

  # Stage next to the output file so we never spill large binaries onto a tmpfs /tmp.
  WORK_DIR="$(mktemp -d "$out_dir/.pack-toolchain.XXXXXXXX")"
  local work="$WORK_DIR"
  local stage="$work/stage"
  mkdir -p "$stage/std-store/k2-std"

  # 1. Blood compiler + trimmed std-store.
  cp "$blood_dir/blood" "$stage/blood"
  chmod 0755 "$stage/blood"
  cp "$blood_dir/std-store/sysroot.k2" "$stage/std-store/sysroot.k2"
  chmod 0644 "$stage/std-store/sysroot.k2"

  # Copy every top-level sealed sysroot file under k2-std/<hash>/ (std.pack,
  # std.names, std.sources, std.catalog, std.catalog.index, std.paths,
  # backing.pack, genesis.k2) so Blood avoids regenerating genesis/backing or
  # falling back to fallback_full_stage. Omit host-only subdirectories
  # (dev-runtime/, std-archive/, and host proofs/).
  local pack_count=0
  local pack_file
  for pack_file in "$blood_dir"/std-store/k2-std/*/std.pack; do
    [ -f "$pack_file" ] || continue
    local src_hash_dir hash_dir entry base
    src_hash_dir="$(dirname "$pack_file")"
    hash_dir="$(basename "$src_hash_dir")"
    mkdir -p "$stage/std-store/k2-std/$hash_dir"
    for entry in "$src_hash_dir"/*; do
      [ -f "$entry" ] || continue
      base="$(basename "$entry")"
      cp "$entry" "$stage/std-store/k2-std/$hash_dir/$base"
      chmod 0644 "$stage/std-store/k2-std/$hash_dir/$base"
    done
    pack_count=$((pack_count + 1))
  done
  [ "$pack_count" -gt 0 ] || die "no std-store/k2-std/*/std.pack found under $blood_dir"

  # 2. Zero-LLVM backend (bb, bbtool, bb-cc wrapper) and Wasm linker (bld).
  cp "$bb" "$stage/bb"
  cp "$bbtool" "$stage/bbtool"
  cp "$bld" "$stage/bld"
  chmod 0755 "$stage/bb" "$stage/bbtool" "$stage/bld"

  # bbtool accepts `cc` as a subcommand (equivalent to invoking via a `bb-cc`
  # symlink), so a 2-line POSIX wrapper stays a plain regular file in the tar.
  cat > "$stage/bb-cc" <<'EOF'
#!/bin/sh
exec "$(dirname "$0")/bbtool" cc "$@"
EOF
  chmod 0755 "$stage/bb-cc"

  # 3. Minimal POSIX no-clang-stub: answers only the two probe invocations and
  #    refuses every real compilation/link fallback with exit 127.
  cat > "$stage/no-clang-stub" <<EOF
#!/bin/sh
if [ "\$#" -eq 1 ] && [ "\$1" = "--version" ]; then
  printf 'clang version 21.0.0 (bb-cc zero-llvm stub)\nTarget: %s\n' '$host_triple'
  exit 0
fi
if [ "\$#" -eq 2 ] && [ "\$1" = "-v" ] && [ "\$2" = "--target=wasm32-unknown-unknown" ]; then
  printf 'clang version 21.0.0 (bb-cc zero-llvm stub)\nTarget: wasm32-unknown-unknown\nThread model: posix\nInstalledDir: /nonexistent\n' >&2
  exit 0
fi
printf 'no-clang-stub: refused fallback to real clang: %s\n' "\$*" >&2
exit 127
EOF
  chmod 0755 "$stage/no-clang-stub"

  # 3b. Bake pre-checked wasm32-unknown-unknown std proofs so cold Wasm builds
  #     hit std-store/k2-std/<hash>/proofs/<wasm-hash>/memo.pack directly
  #     instead of regenerating proofs in XDG_CACHE_HOME.
  if [ "$wasm_proofs" -eq 1 ]; then
    local probe="$work/probe"
    local probe_cache="$work/probe-cache"
    local probe_home="$work/probe-home"
    local probe_tmp="$work/probe-tmp"
    mkdir -p "$probe/guest" "$probe_cache" "$probe_home" "$probe_tmp"
    cat > "$probe/workspace.blood" <<'EOF'
Workspace {
    members: ["guest"]
}
EOF
    cat > "$probe/guest/package.blood" <<'EOF'
Package {
    name: "probe"
    caps: []
    ffi: .Some { value: Ffi {
        symbols: ["probe_fn"]
        common: Link { ld_flags: ["--allow-undefined", "--export-memory"] }
    } }
}
EOF
    cat > "$probe/guest/lib.blood" <<'EOF'
namespace probe
@export("probe_fn")
pub fn probe_fn() -> i32 { 1 }
EOF
    (
      cd "$probe"
      env -i \
        PATH="$PATH" \
        HOME="$probe_home" \
        XDG_CACHE_HOME="$probe_cache" \
        TMPDIR="$probe_tmp" \
        BLOOD_TOOLCHAIN=local \
        BLOOD_JOBS="${BLOOD_JOBS:-1}" \
        BLOOD_THREADS="${BLOOD_THREADS:-2}" \
        BLOOD_CC="$stage/bb-cc" \
        BB_BIN="$stage/bb" \
        BB_REAL_CC="$stage/no-clang-stub" \
        BLOOD_WASM_LD="$stage/bld" \
        BB_CC_OPT=O0 \
        BLOOD_NO_LTO=1 \
        BLOOD_NO_VERDICT_CACHE=1 \
        BLOOD_DEV_CC=clang \
        BLOOD_RELEASE_CC=clang \
        BLOOD_TEST_CC=clang \
        "$stage/blood" --db "$work/probe-db" build probe \
          --target wasm32-unknown-unknown --emit cdylib \
          -o "$work/probe.wasm" --dev >/dev/null
    ) || die "failed to generate wasm32 std proofs (pass --no-wasm-proofs when cross-packing)"

    local proof_count=0
    local memo_file
    for memo_file in "$probe_cache"/blood/k2-std/*/proofs/*/memo.pack; do
      [ -f "$memo_file" ] || continue
      local src_proof_dir wasm_hash k2_hash dst_proof_dir pf pbase
      src_proof_dir="$(dirname "$memo_file")"
      wasm_hash="$(basename "$src_proof_dir")"
      k2_hash="$(basename "$(dirname "$(dirname "$src_proof_dir")")")"
      dst_proof_dir="$stage/std-store/k2-std/$k2_hash/proofs/$wasm_hash"
      mkdir -p "$dst_proof_dir"
      for pf in "$src_proof_dir"/*; do
        [ -f "$pf" ] || continue
        pbase="$(basename "$pf")"
        case "$pbase" in
          *.lock) continue ;;
        esac
        cp "$pf" "$dst_proof_dir/$pbase"
        chmod 0644 "$dst_proof_dir/$pbase"
      done
      proof_count=$((proof_count + 1))
    done
    [ "$proof_count" -gt 0 ] || die "wasm32 probe build produced no k2-std proofs/*/memo.pack"
    rm -rf "$probe" "$probe_cache" "$probe_home" "$probe_tmp" "$work/probe-db" "$work/probe.wasm"
  fi

  # 3c. Pre-compile the 5 built-in v4 Blood plugin drivers to builtins/<name>.wasm
  #     alongside a canonical source digest so cold runs skip spawning `blood`.
  if [ "$wasm_proofs" -eq 1 ] && [ "$pack_builtins" -eq 1 ]; then
    local script_dir repo_root v4_root build_wasm
    script_dir="$(cd "$(dirname "$0")" && pwd)"
    repo_root="$(cd "$script_dir/../.." && pwd)"
    v4_root="$repo_root/v4"
    build_wasm="$v4_root/scripts/build-wasm.sh"
    [ -x "$build_wasm" ] || die "missing $build_wasm"

    local bi_cache="$work/builtins-cache"
    local bi_home="$work/builtins-home"
    local bi_tmp="$work/builtins-tmp"
    mkdir -p "$stage/builtins" "$bi_cache" "$bi_home" "$bi_tmp"

    local bi_name bi_wasm bi_sha
    for bi_name in build command file http random; do
      bi_wasm="$stage/builtins/$bi_name.wasm"
      env -i \
        PATH="$PATH" \
        HOME="$bi_home" \
        XDG_CACHE_HOME="$bi_cache" \
        TMPDIR="$bi_tmp" \
        BLOOD="$stage/blood" \
        BLOOD_TOOLCHAIN=local \
        BLOOD_JOBS="${BLOOD_JOBS:-1}" \
        BLOOD_THREADS="${BLOOD_THREADS:-2}" \
        BLOOD_CC="$stage/bb-cc" \
        BB_BIN="$stage/bb" \
        BB_REAL_CC="$stage/no-clang-stub" \
        BLOOD_WASM_LD="$stage/bld" \
        BB_CC_OPT=O0 \
        BLOOD_NO_LTO=1 \
        BLOOD_NO_VERDICT_CACHE=1 \
        BLOOD_DEV_CC=clang \
        BLOOD_RELEASE_CC=clang \
        BLOOD_TEST_CC=clang \
        "$build_wasm" "$v4_root/plugins/$bi_name" --kind driver --dev -o "$bi_wasm" >/dev/null \
        || die "failed to pre-compile built-in plugin '$bi_name' (pass --no-builtins to skip)"
      bi_sha="$(builtin_src_digest "$v4_root" "$bi_name")"
      printf '%s\n' "$bi_sha" > "$stage/builtins/$bi_name.src.sha256"
      chmod 0644 "$bi_wasm" "$stage/builtins/$bi_name.src.sha256"
    done
    rm -rf "$bi_cache" "$bi_home" "$bi_tmp"
  fi

  # 4. License and notice files from the Blood toolchain directory.
  local lic
  for lic in "$blood_dir"/LICENSE* "$blood_dir"/*-LICENSE* "$blood_dir"/THIRD-PARTY-NOTICES*; do
    [ -f "$lic" ] || continue
    local base
    base="$(basename "$lic")"
    cp "$lic" "$stage/$base"
    chmod 0644 "$stage/$base"
  done

  # 5. Bundle manifest.
  local blood_ver=""
  if blood_ver="$("$blood_dir/blood" --version 2>/dev/null | awk 'NR==1 {print $2}')" && [ -n "$blood_ver" ]; then
    :
  else
    blood_ver="unknown"
  fi
  printf '{\n  "schema": 1,\n  "blood": "%s",\n  "target": "%s",\n  "commits": {\n    "blood": "%s",\n    "bb": "%s",\n    "bld": "%s"\n  }\n}\n' \
    "$(json_escape "$blood_ver")" \
    "$(json_escape "$target")" \
    "$(json_escape "$blood_commit")" \
    "$(json_escape "$bb_commit")" \
    "$(json_escape "$bld_commit")" \
    > "$stage/manifest.json"
  chmod 0644 "$stage/manifest.json"

  # 6. Deterministic ustar archive (regular files only, sorted), compressed with
  #    zstd -19 -T1 by default (or gzip -9 -n with --gzip / .tar.gz / .tgz).
  local fmt="zstd"
  if [ "$force_gzip" -eq 1 ]; then
    fmt="gzip"
  else
    case "$out_abs" in
      *.tar.gz|*.tgz) fmt="gzip" ;;
    esac
  fi
  if [ "$fmt" = "zstd" ]; then
    command -v zstd >/dev/null 2>&1 || die "need zstd (or pass --gzip / a .tar.gz --out path)"
  fi

  local list="$work/files.txt"
  (cd "$stage" && find . -type f | sed 's|^\./||' | LC_ALL=C sort) > "$list"

  # Normalize timestamps to the Unix epoch for BSD tar as well as GNU tar.
  TZ=UTC find "$stage" -exec touch -t 197001010000.00 {} +

  local tmp_out="$work/archive.out"
  local -a compress_cmd
  if [ "$fmt" = "zstd" ]; then
    compress_cmd=(zstd -19 -T1 -q -c)
  else
    compress_cmd=(gzip -9 -n)
  fi

  if tar --version 2>/dev/null | grep -q 'GNU tar'; then
    tar --format=ustar \
      --mtime='UTC 1970-01-01' \
      --owner=0 --group=0 --numeric-owner \
      --no-recursion \
      -C "$stage" -T "$list" -cf - \
      | "${compress_cmd[@]}" > "$tmp_out"
  else
    COPYFILE_DISABLE=1 tar --format=ustar \
      --uid 0 --gid 0 --uname "" --gname "" \
      --no-xattrs --no-fflags --no-mac-metadata \
      --no-recursion \
      -C "$stage" -T "$list" -cf - \
      | "${compress_cmd[@]}" > "$tmp_out"
  fi

  mv -f "$tmp_out" "$out_abs"
  local digest
  digest="$(sha256_file "$out_abs")"
  printf '%s  %s\n' "$digest" "$out_abs"
}

cmd_embed() {
  local bin="" archive="" out=""
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --bin) [ "$#" -ge 2 ] || die "$1 needs a value"; bin="$2"; shift 2 ;;
      --archive) [ "$#" -ge 2 ] || die "$1 needs a value"; archive="$2"; shift 2 ;;
      --out) [ "$#" -ge 2 ] || die "$1 needs a value"; out="$2"; shift 2 ;;
      -h|--help) usage; exit 0 ;;
      *) die "unknown embed flag: $1" ;;
    esac
  done

  [ -n "$bin" ] || die "missing --bin"
  [ -n "$archive" ] || die "missing --archive"
  [ -n "$out" ] || die "missing --out"
  [ -f "$bin" ] || die "missing --bin file: $bin"
  [ -f "$archive" ] || die "missing --archive file: $archive"

  local out_dir
  out_dir="$(dirname "$out")"
  mkdir -p "$out_dir"
  out_dir="$(cd "$out_dir" && pwd)"
  local out_abs="$out_dir/$(basename "$out")"

  WORK_DIR="$(mktemp -d "$out_dir/.embed-toolchain.XXXXXXXX")"
  local work="$WORK_DIR"

  local trailer="$work/trailer.bin"
  local digest
  digest="$(sha256_file "$archive")"
  local size
  size="$(wc -c < "$archive" | tr -d '[:space:]')"

  # Trailer layout (48 bytes):
  #   [0..8)   u64 LE payload_len
  #   [8..40)  32-byte raw SHA-256 of archive
  #   [40..48) 8-byte ASCII magic "TMTB0001"
  if command -v node >/dev/null 2>&1; then
    node -e '
      const fs = require("node:fs");
      const [lenStr, hex, dst] = process.argv.slice(1);
      const buf = Buffer.alloc(48);
      buf.writeBigUInt64LE(BigInt(lenStr), 0);
      Buffer.from(hex, "hex").copy(buf, 8);
      buf.write("TMTB0001", 40, 8, "ascii");
      fs.writeFileSync(dst, buf);
    ' "$size" "$digest" "$trailer"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c '
import struct, sys
length = int(sys.argv[1])
digest = bytes.fromhex(sys.argv[2])
with open(sys.argv[3], "wb") as f:
    f.write(struct.pack("<Q", length) + digest + b"TMTB0001")
' "$size" "$digest" "$trailer"
  else
    die "need node or python3 to write the 48-byte TMTB0001 trailer"
  fi

  local tmp_out="$work/thermite-standalone"
  cat "$bin" "$archive" "$trailer" > "$tmp_out"
  chmod 0755 "$tmp_out"
  mv -f "$tmp_out" "$out_abs"
  printf '%s  %s (embedded %s bytes, sha256 %s)\n' "$(sha256_file "$out_abs")" "$out_abs" "$size" "$digest"
}

sub="${1:-}"
case "$sub" in
  pack) shift; cmd_pack "$@" ;;
  embed) shift; cmd_embed "$@" ;;
  -h|--help|help) usage ;;
  *) usage >&2; exit 2 ;;
esac
