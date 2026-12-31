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
- Opt-in Wasm call-stack and `CODE`-section byte-offset tracking (for DWARF `.debug_line`
  source locations on host calls and traps; zero runtime overhead in the dispatch loops):
  - `types.blood`: added `Config.track_code_offsets: bool` (default `false`).
  - `module.blood`: added `Module.code_section_offset: u64`, `Module.pc_map: Vec<u64>` (packed
    `(ir_pc << 32) | code_offset`, strictly increasing by `ir_pc`), `Module.func_idx_at`, and
    `Module.code_offset_at`.
  - `decode.blood`: recorded `m.code_section_offset = sr.pos` at the start of section 10 (`CODE`)
    payload (before the function-count LEB, matching `R_WASM_FUNCTION_OFFSET_I32`).
  - `validate.blood`: when `track_code_offsets` is `true`, tracked `cur_wasm_off` per Wasm
    instruction and recorded deduplicated `(pc, wasm_off)` entries in `emit_inst`,
    `emit_dst_inst`, and `OP_ADD_IMM_CALL1` fusion (popping stale entries on peephole rollback).
  - `instance.blood`: added `StackFrame { inst_id, func_idx, code_offset }`, `Store.backtrace`,
    and `Store.last_trap_backtrace`; captured the backtrace in `Store.call_step` before
    `abort_active_call` (removing redundant early `s.cross_frames.clear()` calls in
    `call_step_inner` so cross-instance trap frames remain visible until `abort_active_call`).

Do not edit files here directly; make changes upstream and re-sync.
