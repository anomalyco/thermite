# Vendored bwasm (core)

- Package: `bwasm` (vendored pure-Blood WebAssembly 2.0 runtime)
- Commit: 226818682c336463287826278baa26a6ac9a9c5a
- Version: 0.4.0
- Scope: `core/` only (pure Blood, zero unsafe, `caps: []`, WebAssembly 2.0 runtime)
- License: MIT (see `LICENSE`)

## Local edits

- No Blood `0.0.25` -> `0.0.26` compile-time fixes were needed.
- `types.blood`: changed `Config.default().enable_threaded_dispatch` from `true` to `false`.
  The indirect-threaded tail-call tiers (`exec_tc.blood`, `exec_hot_tc.blood`) rely on LLVM
  sibling-call optimization (`--release` / `-O3`) and stack-overflow under default `blood test`
  (`--dev`, `-O0`) as well as targets without guaranteed sibling-call lowering (Windows,
  `wasm32`). Callers building with `--release` on Linux/macOS can opt back in by setting
  `cfg.enable_threaded_dispatch = true`.

Do not edit files here directly; make changes upstream and re-sync.
