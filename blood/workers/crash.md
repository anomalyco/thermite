# Worker report: crash points, at the process level

Branch `blood-crash`, from dev at 9c6b1433. What a `kill -9` in the middle of an apply or a destroy leaves on disk, and
what the next command makes of it, compared between the Rust binary and the Blood one at every crash point the
scenarios use.

## What was under test, and what made it deterministic

A crash point of a scenario is a chaos rule of the fake cloud (`"crash": "before" | "after"`): the cloud answers the
call with `{ crash: true }` and the fake plugin's driver kills its own process with SIGKILL. What is left is the journal
as the run had written it: every write-ahead intent and every row written before the kill, the `.bak` of the write
before the last, and the stack's lock, held by a dead run.

Rust makes each call on a thread of its own: its intent, its call, its row. When the kill lands, the threads of the
other calls in flight are wherever they are, so which writes the journal holds, and in which order (the `.bak`), is
the threads' doing and not the same twice. So the recorder notes it, as it noted for apply which calls landed before
each pass, only with `THERMITE_TAPE`:

- After each write of the journal, under the journal's lock, `{ "note": { "saved": key } }`: the change whose thread
  wrote it (a thread-local set by `run_job`), or null for the run's own writes (`apply/mod.rs` `Run::save`).
- Before each pass but the first, `{ "landed": [key] }`, now written under the journal's lock too, so a pass's snapshot
  and the notes agree on what the pass saw (it was taken a moment after the note, and a row written in between made
  a pass see one the tape said it didn't: 17 apply cases broke on that before the fix).
- A destroy notes what each wave landed, as an apply does before a pass (`apply/destroy.rs`).
- The note `written` of the apply worker is gone: the notes of saves say it.

Notes are appended to the tape as they happen, so a run killed with SIGKILL leaves the notes of everything it wrote.
`crates/thermite/tests/tape.rs` holds the notes of an apply (one per write, two at least per change, the run's own
first).

The Blood host follows them (`thermite.Schedule`, `apply_drive.blood`): on a tape a dispatched change waits; each note of
a save makes the change it names take its next step (its first: the intent; its second: the call and the row) until
it has made as many writes as the Rust thread had; then what landed lands. Notes that end before the next pass are a
run that died: the host makes the writes the Rust run made and kills itself with SIGKILL (`thermite.die`), lock held,
nothing let go of. That covers a kill during a pass too (the tape ends with a pass's note, and the pass's own run is
missing): the next wait finds no notes and dies. Without a tape (`AllLand`) nothing changed. Destroy's waves use the
same flights (`destroy.blood`).

## The cases

`parity/cases/crash_scenarios.json`, written by `scenario-cases.mjs`: one case per crash point, 19 of 19 (18 in an
apply, 1 in a destroy; 10-2 applies a saved plan with `--plan`). Each runs the command the crash point kills, then the
steps after it up to and with the first that applies or destroys again: the wait for the dead run's lock to expire,
changes to the fake cloud, `refresh --check` (10-2), and a deploy as apply, apply, plan. Compared:

- the exit codes (`SIGKILL` for the killed command, on both sides),
- `.thermite/state` after every command: the state, its `.bak`, the lock (its holder, pid and expiry masked),
- everything the commands after the kill print, and the files at the end.

What the killed command printed is not compared ("killed": its events up to the kill are the threads' order).

Parity harness: `"and"` entries `{ sleep }` and `{ cloud }`; `"journal"` (paths taken after every command); `"killed"`;
a signal for an exit code; `$plan` in a fixture's command; `--diff` shows the first lines of each file that differs.
`scenario-cases.mjs` now goes on past a crash point (the fixture runs the killed command and keeps what it left) and
applies the plan saved last (`$plan`; a plan named by its step, `$plan:<name>`, still ends a scenario's cases), so the
scenario cases grew from 358 to 441: what the scenarios do after their crashes is compared too.

## Speed

Scenario 10-3's apply (145 resources, 23 passes) took 190s on the Blood binary, past the harness's 120s: every
decision and derivation of a pass copied the whole eval world (finding 40). The hooks that need no service now run on
the world in place (`EvalBox.decide`, `derive`, `resolve`): a pass of it 3s to 0.7s, the apply to 44s.

## The checks

- Parity, the whole harness twice in a row against the Rust binary of this branch: 884/884 both times (crash 19,
  apply, destroy, plan and refresh of the scenarios 460 with what they do after their crash points, every other area
  as before); `passing.txt` and `PARITY.md` written from the first.
- `blood check`, `blood test --all-reaching` (117: `interval_of`'s test added), `blood build thermite.main`.
- Rust: `cargo fmt --check`, `cargo clippy -p thermite -p thermite-engine --all-targets -D warnings`, `cargo test -p
  thermite --test tape`. The notes are written only with `THERMITE_TAPE`.

## Files

Rust: `crates/thermite-engine/src/apply/mod.rs` (`SAVING_FOR`, the note in `Run::save`, the pass's note under the
journal's lock; `Run.written` gone), `apply/change.rs`, `apply/destroy.rs` (a wave's note), `tape.rs` (the notes'
documentation), `crates/thermite/tests/tape.rs`. Blood: `thermite/apply_drive.blood` (`Schedule` with `follows`/`next`,
`Interval`, `Note`, `interval_of` and its test, flights, `die`), `apply_run.blood` (`Run.saves`), `destroy.blood`,
`eval.blood`, `eval_hooks.blood`. Harness: `parity/parity.mjs`, `scenario-cases.mjs`, `masks.json`, cases, fixtures,
goldens. Docs: `PLAN.md` (the open question closed), `PARITY.md`, `BLOOD-FINDINGS.md` (38), this report.

## For other modules

```blood
service thermite.Schedule { follows() -> bool; next(in_flight: Vec<str>) -> thermite.Interval }   layers AllLand, TapeSchedule
fn thermite.flight_dispatch(mut run, job) -> thermite.Flight; flight_step; flight_finish; flights_follow(mut run, mut in_flight, iv); flight_land(f)
fn thermite.die()
```

Plugin test provides `thermite.AllLand` (no tape) with `thermite.CrashSwitch`: its crash cases are crash.rs's switch,
not a process kill.

## What isn't

- The scenarios end to end on the Blood binary (`thermite-scenarios --bin blood/out/thermite`) wait for the bridge
  (rt.run on ps.run): with the real runtime the fake driver's `kill -9 $PPID` kills the Blood process itself, and the
  notes aren't needed.
- A crash point fired by a fake plugin other than the scenarios' is the same mechanism; there is none.