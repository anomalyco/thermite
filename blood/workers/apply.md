# Worker report: apply (and crash)

Branch `blood-apply`, from dev at a06d3cef. `thermite apply` ported to the Blood host the way plan, refresh and
destroy were: on tapes, the Rust binary recording what its VMs asked and the Blood binary answering every ask again,
every case compared whole with the Rust binary's output.

## What is ported, and how it was verified

**apply** (Rust `apply/mod.rs`, `apply/change.rs`, main.rs's "apply"), in `apply.blood`, `apply_drive.blood`,
`apply_change.blood`, and what it shares with destroy in `apply_run.blood`:

- `thermite.cmd_apply` in place of its stub (it still hands "destroy" to `thermite.cmd_destroy`): the question at a
  terminal (`thermite.asks`, the plan shown, `confirm`, "apply cancelled"), `--yes`, `--plan`, `--json`, the events, the
  result (`render_result`) and the exit codes.
- `thermite.apply_locked`: the plan named (`E_PLAN_UNKNOWN`, its `$reads` taken back but those with secrets) or one made
  and saved now; `check_binds` (`E_PLAN_STALE` for the stack and stage, the serial unless the run resumes this plan,
  the program's digest, the plugins' hashes, other stacks' outputs, `E_SECRET_ROTATED`, a change the plan didn't show);
  the plan event; a plan with diagnostics; the targets pinned first; the run marked running; a plan with nothing to do
  writing nothing; the outcomes (diagnostics, failures, an abort, a continuation that needs approval with its next plan
  saved, changes left waiting) and `finish` (the stack's outputs sealed, its uses, the consumers of other stacks).
- `thermite.drive`: the loop of passes, what a pass adds beyond the approved plan and previews matched once (D3),
  `E_APPLY_LOOP`, abort, dispatching what is approved, known and free (deletes last, in reverse dependency order, the
  old resources of create-first replaces when everything has moved), at most `parallel` in flight, rounds.
- `change_start`/`change_finish` (`run_change`): recipes into the journal, a rename, an adoption's row, options only,
  `E_SECRET_SOURCE`, the intent with the physical name (`physical_name`) and a create's nonce (`fresh_nonce`, a UUID v4),
  destroy-first replaces, the driver input, retries of transient errors with their events, `E_TIMEOUT` with the intent
  kept, typed, coded (`E_OWNED`, `E_RESOURCE_GONE`'s fix) and undeclared errors and settling the intent, outputs, a
  chosen physical ID, deferred fields, secret outputs sealed (`run_keep_secret`, `run_seal`, `run_assemble` with a
  handle's JSON layers), `E_PROVIDER_INCONSISTENT`, replaced resources.

**crash** (`crash.rs`, in `crash.blood`): `thermite.Crash` as a service (a run checks it before every write and every
call, and asks it after a call returned): `thermite.NoCrash` for every command, `thermite.CrashSwitch` for plugin test
(arm, kill, died, revive). crash.rs's test, and one of the layer.

**Calls made at once.** Rust runs an apply's calls on threads, and which have landed when the next pass starts is the
threads' doing: the same apply twice can take another number of rounds (`examples/services`: 6, sometimes 5), and a
pass can see a call's row before the loop has taken its end. So the tape now notes it: before each pass but the first,
Rust writes `{ "note": { "landed": [key], "written": [key] } }`, the calls whose end it took since the last pass, in
order, and those still in flight whose result the journal already held when the pass took the state (Rust:
`tape.rs` `Tape::note`; `apply/mod.rs` `drive`; `apply/change.rs` marks a key written under the journal's lock; only
with `THERMITE_TAPE`, `crates/thermite/tests/tape.rs` holds it). The Blood host dispatches a change by taking its first
step (everything before its call, as Rust's thread does at once), and before each pass makes the calls of what the note
says landed or was written and reports what landed (`thermite.Schedule`: `TapeSchedule` reads the notes of
`THERMITE_RUNTIME_TAPE`; without a tape every call lands before the next pass, `AllLand`). `runtime/tape.blood`'s
`tape_load` passes over note lines.

**destroy** moved onto the shared run (`thermite.Run`, `run_delete` in two steps, `result_json`): unchanged in output.

**Verified** with the parity harness against the Rust binary built from this branch (`target/debug/thermite`; the
recorder changed):

- `apply` (examples): 20 cases. hello (json, text, `--yes`, then the plan after it and another apply, both empty),
  services (dev and prod), probe (a cut and its preview, then the continuation), site, plugin, stacks (shared, then app
  reading its outputs and its consumers file), `--plan` with the plan saved, a stale plan, an unknown plan, nothing to
  do (the serial stays), an update with a delete and a create, a file changed by hand, a plan with diagnostics, a
  program that throws, no stage, and a timeout (`E_TIMEOUT`, intent kept) beside a failed command, applied again.
- `apply` (scenarios): 128 cases, every `apply` step and every `deploy` (as an apply, a second apply and the plan after
  them) the fixtures reach, against the fake cloud, which now serves the scenarios' chaos rules (latency, typed
  failures before and after the call, a resource's live state moved) but crash points. Across all apply cases: 235
  converged, 18 failed, 2 incomplete; 22 retries, 18 failures of 14 tags, 4 previews; creates, updates, replaces,
  deletes, renames, adoptions.
- "unordered" for every apply case with `--json`: the events of calls made at once come in the threads' order.
- Every case of the other areas again, with the fixtures of the examples now holding a project key (a `status` step),
  so both sides seal and fingerprint with one key.

## What isn't, and why

- **Crash points** (`kill -9` in the middle of an apply) aren't in the cases: they end the Rust process, which the
  harness compares; `scenario-cases.mjs` stops a scenario at one. `thermite.Crash` is ported for plugin test.
- **Calls at once without a tape** land in dispatch order before the next pass, one after the other: the same result,
  rounds as Rust's when its calls land together.
- **A driver's own effects** (a file it writes) don't happen on a tape: the cases compare state, not `out/`.
- **The question at a terminal** is ported and unreached: the harness has no terminal.

## Files

Blood (new): `thermite/apply.blood`, `apply_drive.blood`, `apply_change.blood`, `apply_run.blood`, `crash.blood`.
Changed: `thermite/destroy.blood` (onto the shared run), `stubs_pipeline.blood` (no `cmd_apply`),
`runtime/tape.blood` (notes). Rust: `crates/thermite-engine/src/tape.rs` (`Tape::note`), `apply/mod.rs`
(`Run.written`, the note in `drive`), `apply/change.rs` and `apply/destroy.rs` (the marks), `crates/thermite/tests/tape.rs`.
Harness: `parity/parity.mjs` (`"and"`, `$plan`), `parity/fakecloud.mjs` (chaos), `parity/scenario-cases.mjs` (apply and
deploy cases), `parity/masks.json` (a run's ID), `parity/cases/apply.json`, `apply_scenarios.json`, fixtures,
goldens. Docs: `BLOOD-FINDINGS.md` (37), `PARITY.md`, this report.

## The checks

- `blood check`: ok, 3210 definitions. `blood test --all-reaching`: 116 passed, 0 failed (crash.blood's tests among them).
- `blood build thermite.main -o out/thermite`: ok.
- Parity, the whole harness twice in a row against `target/debug/thermite`: 782/782 both times (apply 148, destroy 53,
  plan 212, refresh 23, and every other area); `passing.txt` and `PARITY.md` written from it.
- Rust: `cargo fmt --all --check`, `cargo clippy -p thermite --all-targets -- -D warnings`, `cargo test -p thermite
  --test tape` (the notes) pass. The note is written only with `THERMITE_TAPE`: what a command prints and writes is
  unchanged.
- Every new file is under 1,500 lines (the largest, `apply_change.blood`, 554).

## Blood findings added

37. `std.text.from_utf8` takes an owned `Vec<u8>`, where `from_utf8_lossy` and `is_valid_utf8` take a view.

## For other modules

Plugin test (the blood-plugintest worker) calls what case.rs calls of the engine, under the Rust names where they
exist:

| Rust (case.rs, journal.rs) | Blood |
| --- | --- |
| `Engine::apply(None, events)` | `thermite.engine_apply(o, m, .None)`: takes and lets go of the lock, returns the result |
| `Engine::destroy(events)` | `thermite.engine_destroy(o, m)` |
| the `events` sink, `quiet` | `service thermite.Events { event(e) }`: `JsonEvents`, `TextEvents`, `QuietEvents`, or a layer of its own that keeps them (the events of a run that was killed) |
| `crash::Crash`, `Past`, `Died` | `service thermite.Crash` (`dead`, `after`, `arm(past)`, `kill`, `died`, `revive`), `thermite.Past`, `thermite.Died`; `CrashSwitch` arms it, `NoCrash` for commands |
| the threads' schedule | `service thermite.Schedule`: `AllLand` (no tape), `TapeSchedule` (the notes of THERMITE_RUNTIME_TAPE) |
| `Engine::plan`, `refresh` | `thermite.plan_stack`, `thermite.refresh_stack` (unchanged) |

```blood
fn thermite.engine_apply(o: thermite.Opened, m: thermite.Machine, plan_id: Option<str>) -> jv.Json needs { thermite.EvalBox, thermite.Crash, thermite.Schedule, rt.Backend, thermite.PluginBox, thermite.HandleStore, std.sys.Host, thermite.Events } fails { thermite.Diag }
fn thermite.engine_destroy(o: thermite.Opened, m: thermite.Machine) -> jv.Json needs { thermite.EvalBox, thermite.Crash, rt.Backend, thermite.PluginBox, thermite.HandleStore, std.sys.Host, thermite.Events } fails { thermite.Diag }
fn thermite.apply_locked(o, m, plan_id: Option<str>, run_id: str) -> jv.Json   (same needs; the lock already held)
fn thermite.destroy_locked(o, m, run_id: str) -> jv.Json
fn thermite.drive(mut run: thermite.Run, m, mut approved: jv.Json, previews: jv.Json, mut reads) -> thermite.Progress
fn thermite.check_binds(o, plan, state, pass, rows) fails { thermite.Diag }
struct thermite.Run { o, id, plan, state, recovering }; thermite.run_save, run_event, run_delete(_start/_finish), destroy_physical, result_json, timed_out, physical_name, fresh_nonce
```

A crash case provides `thermite.CrashSwitch` and a `thermite.Events` that keeps what came around `engine_apply` or
`engine_destroy`; `EvalBoxMem`, `HandleStoreMem` and `PluginBoxMem` as `cmd_apply` does.

## Temporary stubs

`stubs_pipeline.blood` holds `cmd_plugin_test` and `cmd_plugin_fake`, for the plugin-test port.