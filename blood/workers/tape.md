# Worker report: the tape (the scripted fake, end to end)

Branch `blood-tape`. The recorder in the Rust engine and the replay in Blood, as PLAN.md's phase 3 has them.

## What is ported, and how it was verified

**The recorder (Rust), `crates/thermite-engine/src/tape.rs`.** `THERMITE_TAPE=<file>` (read at the composition root,
`crates/thermite/src/config.rs`, into `Machine.tape`) makes the binary append one JSON line per VM run:
`{ "key", "purpose", "script", "spec", "events", "outcome" }` in the seam's vocabulary. The module's doc comment has
the whole format; `blood/runtime/tape_json.blood` has the value form again.

- Every place the engine runs JavaScript records: a program pass (`eval/mod.rs`, purpose `Program`), plan()
  (`driver::call_plan_with`, `Plan`; from the eval host and plugin test's probes), a driver call
  (`driver::call_driver_within`, `Driver`) and a fake's answer (`plugintest/fake.rs`, `Fake`; from `plugin test`, not
  from `plugin fake`, which has no machine).
- Events, in the VM's order: each host function call with its arguments and answer (`tape::function` wraps the
  `HostFunction::new` closures), each decision and derivation the hooks were asked with the verdict, each namespace
  path (`resolve_name` now returns the helper and its two leading arguments; the trampoline is
  `Bind { global: "__t", member, leading: [instance, type] }`, a failure `Missing`), each module a run loads
  (`thermite:prelude`, the entry file, each imported file or a plugin's components, `thermite:plugin-loader`,
  `plugin:<name>/<path>`, or the failure where it can't), and for a driver each split and seal. The direct functions
  `__h_items`, `__h_label` and the trampoline's call make no event; the spec lists no direct function as a global.
- A driver call that is recorded gets a library of its own (`Std::new` over the machine's `Host` with
  `tape::Recording` around the run's handles), so what any thread of psychoscript-std reveals or seals lands in that
  call's run. Only when recording.
- A split's secret is written as `sha256:<hex>` and its length; what a driver seals is written as it is (the replay
  hands it to the Blood host), so the file is created mode 0600 and the doc says a tape of a real account holds
  secrets. A fake's script is its whole file sent with every request, so a fake run has the code's `sha256` instead.
- `Plugin` keeps `sources`, the code each module was compiled from (what a `module` event carries).
- Off: every site holds an `Option` and does nothing with `None`; `DriverEnv::new` is unchanged (`with_tape` sets
  it), and `call_plan` keeps its signature (`call_plan_with` takes the tape).
- Verified: `crates/thermite/tests/tape.rs` (a plan of `examples/hello` prints the same with and without the tape
  and records `Plan plan.js#plan` twice then `Program <program>`, with the modules, calls, binds, labeled values,
  derivations and decisions expected; an apply of `examples/services` records two seals and a split whose secret is
  a digest, in driver runs with `mode: world` and the library's user agent). By hand: `plugin test plugins/http
  --quick` with a tape records plan, program, driver and fake runs.

**The replay (Blood), `blood/runtime/tape.blood`, `tape_json.blood`.**

- `rt.replay(spec, script)` (what `rt.run` calls on the tape backend) takes the run from `rt.Engine.take(key,
  want)`: the key is `rt.tape_key` (`<Purpose> <file>#<function>` when the bindings have `__file` and `__name`, else
  `<Purpose> <script name>`), `want` is the bindings written masked (`rt.tape_mask`: every secret token's tag, and a
  string under the key `nonce`). The first run not replayed yet with both: a plan's passes in order, an apply's
  driver calls in any order.
- It compares the spec (written masked, globals sorted, the std's `cwd` left out), then asks every event again:
  `rt.Host.call/decide/derive/resolve/module`, `rt.Secrets.split` (the recorded data retagged from the Rust run's
  token tag to the Blood run's, learned from the bindings and from the seals' answers) and `rt.Secrets.seal`, and
  compares each answer with the recorded one as the tape's JSON text, token tags masked. A different answer ends the
  run with kind `TapeDiverged` and `the host answered event <i> of run <key>, <what>, otherwise than the recording:
  Blood <answer>, Rust <answer>` (each clipped to 2,000 bytes), and calls `rt.Engine.diverged`. A missing run or a
  different spec diverges the same way. Otherwise the run ends with the recorded outcome, its tokens retagged.
- `rt.TapeBackend: rt.Backend` holds the runs, which were replayed and the divergences in a
  `std.sync.Shared<std.sync.Mutex<rt.TapeState>>`; `rt.Backend` gained `load(runs)` and `take(key, want)`.
  `rt.tape_load(text)` parses a tape's lines into it (a bad line is a divergence).
- `blood/thermite/main.blood`: with `THERMITE_RUNTIME_TAPE` set it provides `rt.TapeBackend` loaded with that file
  (an unreadable file is a divergence, nothing printed), else `rt.NoBackend`. `--version` is the same with and
  without.
- The runtime package depends on `jv`, and its tests may read files (`test_caps: [.Fs]`).
- Verified: `runtime/tape_tests.blood`, 7 tests: a host that answers as recorded ends the run as recorded (value and
  logs); one that answers otherwise gets `TapeDiverged` naming `event 1 ..., the call of __h_plugin` with both
  answers, and one divergence noted; a run is replayed once, a different spec diverges; a driver run's seal and split
  under another token tag and another nonce replay and its outcome comes back retagged; tags are found and masked;
  values of every tagged form read and write back byte for byte; `runtime/testdata/hello-plan.jsonl` (a recorded
  `thermite plan --json` of `examples/hello`, 27 KB, 3 runs) parses whole, and its keys, call count and spec (written
  back) are the Rust engine's. By hand, a throwaway test read the 49 runs of an apply of `examples/services` (432
  KB: drivers, seals, splits, 35 plan() runs) and wrote every spec and every recorded answer back byte for byte as
  tape.rs wrote it.

## What isn't, and why

- **Compile checks aren't recorded** (`Purpose.Check`): `Plugin::load` compiles a plugin's modules with no tape in
  reach, and threading one in changes the signature of every caller. The Blood plugin loader needs its compile errors
  from somewhere (A18, the parser) or a tape of them; a `Check` run with the module's code and the outcome is the
  shape, if the plugin area wants it.
- **`thermite plugin fake`** serves its fake without a tape: `plugintest::serve` has no machine.
- **No command runs on the tape yet.** `plan`, `apply` and the rest are other areas' stubs; nothing calls `rt.run`
  outside the tests. The tape area's parity cases (`blood/parity/cases/tape.json`, a plan of the `project` fixture,
  JSON and human) are recorded and differ until the eval and plan areas land; the harness can't set
  `THERMITE_RUNTIME_TAPE` for a case (it deletes it), so a case that replays needs the harness to record a tape with
  the Rust run and hand it to the Blood one: a change to `parity.mjs` (not in this area).
- What crosses that `rt.Value` has no variant for (a `Date`, a `RegExp`, a URL, `Headers`, a token) is written
  `{ "other": "<kind>" }` and read as `Undefined`. A run's result is psychoscript's `Data` (JSON), so its numbers
  are what JSON keeps.
- The spec of a program pass names the Rust host's globals in the seam's form; the Blood eval host has to give the
  same names (`__thermite_ns`, `__thermite_stage`, the 16 `__h_*`), or change the prelude and the recorder together.

## Files

Rust: `crates/thermite-engine/src/tape.rs` (new), `driver.rs`, `engine.rs`, `eval/mod.rs`, `eval/declare.rs`,
`lib.rs`, `planmode.rs`, `plugin.rs`, `plugintest/{fake,mod,probe}.rs`, `crates/thermite/src/config.rs`,
`crates/thermite/tests/tape.rs` (new). Blood: `blood/runtime/{tape,tape_json,tape_tests}.blood`, `run.blood`,
`package.blood`, `runtime/testdata/hello-plan.jsonl`, `blood/thermite/main.blood`, `blood/BLOOD-FINDINGS.md` (9),
`blood/parity/cases/tape.json`, `blood/parity/golden/tape/`.

## The checks

```
cargo fmt --all --check                                 ok
cargo clippy --workspace --all-targets -- -D warnings   ok
cargo test -p thermite-engine                           57 + 11 passed
cargo test -p thermite --test cli                       19 passed
cargo test -p thermite --test tape --test plugin --test credentials --test replace --test drift --test effects
  --test schemas --test stages --test timeouts          all passed
blood check                                             ok: 319 definitions checked
blood test                                              ok passed=20 failed=0
blood build thermite.main -o out/thermite               ok
```

## Parity

`node blood/parity/parity.mjs --rust .../thermite-blood/target/debug/thermite`: 17/21 the same (cli 15/15,
reference 2/2, project 0/2, tape 0/2). The tape cases are a plan, which no area has ported yet.

## Blood findings added

9. A view of a temporary (`std.crypto.sha256(std.bytes.of_str(t).view_of())`) is refused as `LenderKilled`, with a
   fix that doesn't apply; bind the temporary to a local.

## For other modules

```blood
fn rt.run(spec: rt.RunSpec, script: rt.Script) -> rt.Outcome needs { rt.Host, rt.Secrets, rt.Backend }   // unchanged
fn rt.replay(spec: rt.RunSpec, script: rt.Script) -> rt.Outcome needs { rt.Host, rt.Secrets, rt.Backend }
layer rt.TapeBackend: rt.Backend
service rt.Backend { kind, load(runs: Vec<rt.TapeRun>), take(key: str, want: str) -> Option<rt.TapeRun>, diverged(what: str), divergences() -> Vec<str> }
fn rt.tape_load(text: str) needs { rt.Backend }
fn rt.tape_parse(line: str) -> rt.TapeRun fails { rt.TapeBad }
fn rt.tape_key(spec: rt.RunSpec, script: rt.Script) -> str
fn rt.tape_want(spec: rt.RunSpec) -> str
fn rt.tape_mask(v: rt.Value) -> rt.Value
fn rt.tape_mask_text(s: str) -> str
fn rt.tape_tag(s: str) -> str
fn rt.tape_retag(s: str, to: str) -> str
fn rt.tape_value(v: rt.Value) -> jv.Json                    // and rt.tape_read_value(j) fails { rt.TapeBad }
fn rt.tape_return / tape_verdict / tape_derived / tape_resolved / tape_module / tape_failure / tape_place / tape_global(..) -> jv.Json
fn rt.tape_spec(s: rt.RunSpec, masked: bool) -> jv.Json
fn rt.tape_pieces(p: Option<Vec<rt.Piece>>) -> jv.Json      // a secret as its digest
fn rt.utf16_lossy(units: Vec<u16>) -> str
fn rt.DecisionKind.name(k) -> str, rt.Purpose.name(p) -> str
struct rt.TapeRun { key, script, spec, events, outcome, want }; enum rt.Event; enum rt.TapePiece; struct rt.TapeBad
```

Rust: `thermite_engine::tape::{Tape, Run, Purpose, Spec, Recording, function, value, of_json, limits, plan_mode,
global_value, error_failure}`, `Machine.tape`, `DriverEnv::with_tape`, `DriverEnv.tape`,
`driver::call_plan_with(plugin, input, tape)`, `Plugin.sources`, `Fake::start(file, plugin, tape)`.

What the eval host has to do to replay a pass: build the spec as `eval/mod.rs` `pass_spec` does (plan mode with
planmode's two messages, labels on, `["pending:", "secret:"]`, the namespace, the stage, the 16 host functions in any
order, timeout 20 s) and name the script `<program>`; a driver call's bindings are `__file`, `__name`, `__fallback`,
`__input` in that order, with `std: { cwd, user_agent: "thermite/<version>" }`.

## Temporary stubs

None. `rt.NoBackend` stays the backend without a tape. AGENTS.md's list of the thermite crate's test files doesn't
name `tests/tape.rs` yet, and PLAN.md's "The scripted fake" is still accurate.