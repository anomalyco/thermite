# Worker report: the pipeline (plan, refresh and destroy on the seam)

Branch `blood-pipeline`. `thermite plan`, end to end, on the seam: the eval host, the labels, the plan and the plugin
protocol, then `thermite refresh` and `thermite destroy` on the same driver protocol. Everything runs on tapes (the
scripted fake runtime): the Rust binary records what its VMs asked of the host, and the Blood binary answers every one
of those asks again; a different answer ends the run as `TapeDiverged`, which changes what the command prints.

## What is ported, and how it was verified

**The eval host** (Rust `eval/mod.rs`, `calls.rs`, `declare.rs`, `read.rs`, `instance.rs`, `decide.rs`, `derive.rs`):
`thermite.run_pass` runs a pass with `rt.run` under the spec `pass_spec` records (plan mode with planmode's two
messages, labels on, `["pending:", "secret:"]`, `__thermite_ns`, `__thermite_stage`, the 16 `__h_*`, 20 s) and the
script `<program>`. `thermite.PassHost` is the per-pass `rt.Host` layer: `call` is the 16 host functions (the 12 the
Rust `host` wrapper runs, with their arguments crossing out through `from_vm` and the answer in through `to_vm`, a stop
kept in the state and answered `Interrupt`; and `__h_missing`, `__h_component_exit`, `__h_pending`, `__h_finish`),
`decide` and `derive` are decide.rs and derive.rs (the questions, D34's one assumption per question, previews,
`E_SECRET_BRANCH`/`E_SECRET_OP`, cuts), `resolve` is `resolve_name` (a `Bind` to `__t.declare`/`read`/`pluginComponent`
with the instance and the type, or the `Missing` failure kept for the program's error), and `module` answers
`thermite:prelude` (`thermite.PRELUDE`), the entry file, each imported file (prepared by `thermite.prepare`) and a
plugin's components (prepared, by `plugin:<name>/components.js`), failing as `__h_load` does. The pass's state lives in
`thermite.EvalBox` (BLOOD-FINDINGS.md, 23): each op takes the world out, works on it and puts it back, so a host function
can make the nested `rt.run`s of plan() and the identity check.

**The labels** (`labels/mod.rs`, `labels/crossing.rs`): `thermite.Placeholders` (placeholders of pending values, numbers,
handles, `readable`) in labels.blood; `to_vm`/`from_vm` with every rule of `Walk` (labeled parts and `pieces`, text split
at placeholders and pending numbers' digits, forged text, `[object Object]`, assets) in crossing.blood; vm.blood is
`HostValue::from_json`, `to_json` and `Data::to_json` over `rt.Value`. crossing.rs's six tests are labels_tests.blood.

**The plugin protocol** (`driver.rs`, `planmode.rs`): `thermite.call_driver`, `call_driver_within` and `call_plan` run
the CALL harness byte for byte through `rt.run` with the bindings `__file`, `__name`, `__fallback`, `__input` (a
driver's input through `HandleStore.to_driver`, its result back through `from_driver`), the limits of each, and for a
driver `std: { cwd, user_agent: "thermite/0.0.0" }` and `rt.Secrets` over the run's handles (`thermite.DriverSecrets`).
`thermite.PluginHost` answers a plugin run's modules: `thermite:plugin-loader` (LOADER, byte for byte) and
`plugin:<name>/<path>`, each file prepared as a module with its imports resolved inside the folder, as `load_modules`
keeps `sources` (cached per hash and path in `thermite.PluginBox`). A timeout is `E_TIMEOUT`, a coded error, a typed
one and a bug as Rust words them. planmode.blood has the two messages and `planmode_refused`.

**The plan** (`plan.rs`, `resource.rs`, `model.rs`, `engine.rs` `plan`): `evaluate` (read rounds, `E_READ_LOOP`,
failed reads first, adoptions), `build_plan` (changes, deletes, the checks: protect, refusals, `E_RECREATE_AMBIGUOUS`,
`E_HAS_CONSUMERS`; cuts with previews, at most four, in Rust's order; plugins, instances, pinning, read, secret and
output pins; the summary; the ID as the digest; `$reads`), `plan_resource`, `check_props`, `outputs_from_row`, and
`thermite.cmd_plan` in place of its stub, which saves the plan and prints it without `$reads`.

**refresh** (`refresh.rs`, `engine.rs` `hold*`, `row_config`, `credential_note`, `verify_target`, `take_lock`):
`thermite.cmd_refresh`: interrupted runs, each row read through its plugin with its config resolved again and its
target verified once per plugin and config, `beside_secrets`, drift of props and outputs, `E_DRIFT_UNMANAGED`, deferred
fields, `--write` under the stack's lock. Rows are read one after the other (Rust: 16 at once).

**destroy** (`apply/destroy.rs`, and of `apply/mod.rs` and `change.rs` what a delete takes: `Run`, `Failed`,
`run_delete`, `destroy_physical`, `timed_out`, `row_for_driver`, `result_json`, `delete_marker`): `thermite.cmd_destroy`,
which the `cmd_apply` stub calls for "destroy": consumers, protect, refusals, credentials verified, the plan event,
reverse dependency waves, each delete bracketed by its intent and the row's removal, retained rows left, the emptied
stage keeping its serial, consumers dropped, the question at a terminal (`thermite.asks`, `thermite.confirm`) and the
exit codes. The calls of one wave run one after the other, in job order.

**The tape** (`runtime/tape.blood`): a token's number depends on the order the calls of a command made at once took
handles, which isn't the same twice (a destroy's wave). The replay now matches a run's bindings and compares answers with
each token's number replaced by the order it first appears in (`rt.tape_renumber`), and maps each of the Rust run's
tokens to the Blood run's at the same place, in the bindings and as each seal answers (`rt.tape_tokens`,
`rt.tape_swap`), for what a split sends and for the outcome. Two tests in tape_tests.blood.

**Verified** on tapes with the parity harness, the Rust binary of the same commit, every case compared whole (stdout,
stderr, exit code, the files named):

- `plan`: 198 cases. The examples on the shipped plugins (hello, services, probe, site, plugin, stacks; text and
  `--json`; before and after an apply; a stack reading another's outputs), a TypeScript project, the errors a plan opens
  with (no project, no stage with and without `--dir`, no program, two entries, a syntax error, a pending value a
  program throws on, a clock read past the scan), and 166 cases from the scenarios: the program before its first step
  and every step that runs `plan`, with what the steps before made again by the fixture (overlays, removed files,
  fills, cloud changes, locks, deploys, applies, refreshes, destroys) against `scenarios/plugins/fake` and its fake
  cloud. They cover 28 diagnostic codes, 23 cuts with 18 previews, 49 updates, 19 deletes, 10 replaces, 13 adoptions, 73
  reads and 56 secret pins.
- `refresh`: 20 cases: the examples clean, with a file changed and removed by hand, `--check`, `--write` (state
  compared), and the drift scenario's five refreshes.
- `destroy`: 41 cases: the examples (state compared, consumers files compared), a stack with a consumer, a fresh stage,
  and every `destroy`/`teardown` step of the scenarios the fixtures reach (`"unordered"`: Rust prints the events of a
  wave's calls in the order its threads run).
- `tape`: the tape area's two cases.

## The harness (blood/parity)

- `"tape": true`: the Rust side runs with `THERMITE_TAPE`, the Blood side with `THERMITE_RUNTIME_TAPE` on that tape,
  the Rust side's directory written `<dir>` and read back as the Blood side's; `--record` keeps it gzipped beside the
  golden JSON (`<name>.tape.jsonl.gz`).
- Fixtures: `"copy"` (folders of the repository), `"scenario"` (a scenario's project as its runner lays it out, its
  fake cloud seeded and served by `fakecloud.mjs`, a port of `crates/thermite-scenarios/src/fake.rs` without chaos, one
  server for the run, `FAKE_CLOUD_URL` naming each project's file), steps as objects (`run`, `deploy`, `copy`, `rm`,
  `write`, `cloud`, `fill`), a case's `env`.
- `"unordered": true` compares stdout's lines in any order; `--diff` prints the first lines that differ.
- `scenario-cases.mjs` writes the scenarios' plan, refresh and destroy cases and fixtures. It stops a scenario at a step
  it can't make again: a chaos rule, a command in the background, an apply of a saved plan (`$plan`).

## What isn't, and why

- **apply**: not this area. `cmd_apply` stays a stub for "apply" (stubs_pipeline.blood) and calls `thermite.cmd_destroy`
  for "destroy".
- **Calls at once**: reads of a refresh, a destroy's wave and a plan's reads and adoptions run one after the other. The
  output is the same but for the order of a wave's events, which Rust's own isn't fixed in.
- **What only a real runtime shows**: the replay answers what the Rust VMs asked; a program the Blood host would steer
  otherwise than the Rust host (a different label, a different cut) shows as a divergence, not as a different run.
- **Plugin modules**: a run's module is any file of the plugin's folder, prepared when asked for; Rust compiles the
  files driver.js and plan.js reach when the plugin loads, so a file nothing imports, or one that doesn't prepare,
  answers differently only for code that imports it by a path Rust never compiled. A plugin's components are prepared
  when the program loads them; Rust refuses to load a plugin whose components don't prepare.
- **Scenario steps with chaos** (failures, crash points, latency) aren't in the cases: fakecloud.mjs doesn't serve chaos.
- **The question at a terminal** is ported (`asks` with `std.sys.Stdio.is_tty`, `confirm`) and no case reaches it: the
  harness has no terminal.

## Files

Blood (new): `thermite/vm.blood`, `labels.blood`, `crossing.blood`, `labels_tests.blood`, `model.blood`,
`driver.blood`, `planmode.blood`, `eval.blood`, `eval_calls.blood`, `eval_declare.blood`, `eval_read.blood`,
`eval_hooks.blood`, `eval_tests.blood`, `resource.blood`, `plan.blood`, `plan_cmd.blood`, `recipes.blood`,
`refresh.blood`, `destroy.blood`, `stubs_pipeline.blood` (what was left of `stubs_run.blood`, which is gone).
Changed: `thermite/plugin_types.blood`, `plugin.blood` (`Plugin.folder`), `runtime/tape.blood`,
`runtime/tape_tests.blood`. Harness: `parity/parity.mjs`, `parity/fakecloud.mjs`, `parity/scenario-cases.mjs`,
`parity/cases/{tape,plan,plan_scenarios,refresh,refresh_scenarios,destroy,destroy_scenarios}.json`, `parity/fixtures/`
(`example-*`, `plan-*`, `project-ts`, `scenario-*`), `parity/golden/{tape,plan,refresh,destroy}/`, `parity/passing.txt`.
Docs: `BLOOD-FINDINGS.md` (23, 24), `PARITY.md`, `CONTRIBUTING.md`. No Rust changed.

## The checks

```
blood check                                  ok: 1610 definitions checked
blood test --all-reaching                    ok passed=105 failed=0
blood build thermite.main -o out/thermite    ok
node blood/parity/parity.mjs --rust .../thermite-blood/target/debug/thermite
  parity: 450/450 cases the same (100%)
  cli 15/15, destroy 41/41, plan 198/198, project 101/101, reference 2/2, refresh 20/20, scaffold 47/47,
  schema 12/12, tape 2/2, vault 12/12
```

## Blood findings added

23. A layer's state can't be borrowed across a service call: the eval host takes its world out of the layer
    (`Vec.pop` in `with_mutex`) for the length of a host call and puts it back.
24. `Vec.insert` fails `NotFound` past the end, and `u64` has no `saturating_mul`.

## For other modules

```blood
// plan
fn thermite.cmd_plan(dir: str, stage: Option<str>, m: thermite.Machine, dir_flag: str) -> jv.Json needs { std.sys.Host, rt.Backend } fails { thermite.Diag }
fn thermite.plan_stack(o: thermite.Opened) -> thermite.Plan needs { thermite.EvalBox, thermite.HandleStore, thermite.PluginBox, rt.Backend, std.sys.Host } fails { thermite.Diag }
fn thermite.eval_world(o: thermite.Opened) -> thermite.World          // provide { EvalBoxMem, HandleStoreMem, PluginBoxMem }, HandleStore.start(o.key, seed), EvalBox.put(world)
fn thermite.handle_seed() -> Vec<u8> needs { std.sys.Random } fails { thermite.Diag }
fn thermite.evaluate(rows: Vec<thermite.Row>, targets: jv.Json, mut reads: Vec<thermite.ReadEntry>, assumptions: Vec<bool>) -> thermite.PassOutput needs { EvalBox, HandleStore, PluginBox, rt.Backend, std.sys.Host }
fn thermite.build_plan(state: thermite.State, pass: thermite.PassOutput, mut reads: Vec<thermite.ReadEntry>, with_previews: bool) -> thermite.Plan needs { same }
fn thermite.run_pass(input: thermite.PassInput) -> thermite.PassOutput needs { same }
fn thermite.rows_for_eval(state) -> Vec<thermite.Row>; thermite.changes_of(pass, rows) -> Vec<thermite.PlanChange>; thermite.unreached(pass, rows) -> Vec<str>
fn thermite.covers(shown: jv.Json, now: jv.Json) -> bool;  thermite.output_pin(value) -> jv.Json;  thermite.printable(plan) -> jv.Json
fn thermite.plan_resource(def, key, props, row: Option<Row>, ctx, instance_pending, hook) -> thermite.Planned;  thermite.check_props(def, type_name, props) -> Vec<thermite.Problem>
struct thermite.Plan { id, json, diagnostics, complete }; struct thermite.PlanChange (json()); enum-like copy enum thermite.Action (name(), rank())
model.blood: Instance (plugin: index into EvalCtx.plugins), Options, Decl, Planned, Cut, ReadRequest, AdoptRequest, ReadResult (json()), PassOutput; planned_get/put, reads_get/put, names_add
// the eval world
struct thermite.World { ctx: EvalCtx, input: PassInput, state: PassState, entry_name, entry_code }; service thermite.EvalBox { take() -> World; put(w) }; layer thermite.EvalBoxMem
fn thermite.ctx_identity(mut ctx, plugin, config, at: Option<str>) -> jv.Json fails { thermite.Raise }
fn thermite.ctx_verify_target(mut ctx, plugin, config, target, where_: str) fails { thermite.Diag }
fn thermite.ctx_plugin(ctx, index) -> thermite.Plugin; ctx_plugin_by_hash(ctx, hash) -> Option<u64>; ctx_source_digest(ctx) -> str
fn thermite.entry_of(stack_dir: str) -> str fails { thermite.Diag };  thermite.location(stack: str) -> Option<thermite.Located>
// the plugin protocol (provide { thermite.PluginBoxMem } and a HandleStore)
fn thermite.call_driver(plugin, cwd: str, function: str, fallback: Option<str>, input: jv.Json) -> jv.Json needs { rt.Backend, thermite.PluginBox, thermite.HandleStore, std.sys.Host } fails { thermite.DriverError }
fn thermite.call_driver_within(plugin, cwd, function, fallback, input, timeout_ms: Option<u64>) -> jv.Json (same)
fn thermite.call_plan(plugin, input) -> jv.Json (same);  thermite.driver_config(config, target) -> jv.Json
enum thermite.DriverError { Typed { tag, message, transient }, Coded { code, message, fix }, Bug { message } }
fn thermite.run_read(plugin, cwd, instance, config, target, type_name, args, at) -> thermite.ReadResult fails { thermite.Diag }
// labels
fn thermite.to_vm(value: jv.Json, mut places) -> rt.Value;  thermite.from_vm(value: rt.Value, places) -> thermite.Crossed;  thermite.known(key, value)
struct thermite.Placeholders (placeholders(), pending/secret/value/text/handle/declared/answers/nullable/readable)
fn thermite.vm_of_json(jv.Json) -> rt.Value;  vm_to_json(rt.Value) -> Option<jv.Json>;  vm_data(rt.Value) -> jv.Json
// credentials without a program, refresh, destroy
fn thermite.hold_secret(ctx, rows, id) -> bool; hold(mut ctx, rows, recipes, id, depth) -> bool; config_again(..); row_config(mut ctx, rows, recipes, plugin: PluginRef) -> jv.Json; credential_note(ctx, recipes, plugin) -> str
fn thermite.take_lock(o: thermite.Opened, holder: str, now: u64, lease: u64) fails { thermite.Diag }
fn thermite.cmd_refresh(dir, stage, m, write, dir_flag) -> thermite.Refreshed needs { std.sys.Host, rt.Backend } fails { thermite.Diag }
fn thermite.cmd_destroy(dir: str, args: thermite.Args, m: thermite.Machine, dir_flag: str) -> u8 needs { std.sys.Host, rt.Backend } fails { thermite.Diag }
fn thermite.run_event(json: bool, name: str, fields: jv.Json) needs { std.sys.Stdio };  struct thermite.Failed (json());  thermite.timed_out(key, at, operation, bound) -> thermite.Failed
fn thermite.asks(yes: bool, json: bool) -> bool needs { std.sys.Host };  thermite.confirm(question: str) -> bool needs { std.sys.Stdio };  thermite.delete_marker(row) -> thermite.PlanChange
// the tape
fn rt.tape_renumber(s: str) -> str;  rt.tape_tokens(s: str) -> Vec<str>;  rt.tape_swap(s, from, to, fallback) -> str
```

## Temporary stubs

`stubs_pipeline.blood` holds what was left of `stubs_run.blood`: `cmd_plugin_test` and `cmd_plugin_fake` unchanged, and
`cmd_apply`, which now calls `thermite.cmd_destroy` for "destroy" and is `E_NOT_PORTED` for "apply". **The merge**: the
apply port replaces `cmd_apply` and keeps calling `thermite.cmd_destroy` for "destroy" (its event printing is
`thermite.run_event`, its result view `thermite.render_result`); the plugin-test port replaces the other two. The
apply port can reuse destroy.blood's `Failed`, `timed_out`, `run_event` and the delete path, and recipes.blood for the
credentials of a row.