# Host compatibility

Run `./scripts/scenarios.sh` for scenario assertions and model checks. Run
`node blood/semantics/run.mjs --blood blood/out/thermite` for planning cases.
Both exercise JavaScript in the embedded VM.

The tables below are historical measurements from the port. The two-host
baseline is available at `b0138cf6`. Recorded runs help check compatibility but
don't exercise the VM on new programs. Keep replay bundles private: they may
contain test projects, state and keys.

## Scenarios and model checks

| Runtime | Scenarios as specified | Model checks |
|---|---:|---:|
| 65a2394 | 20/58 | 2/4 |
| 67404d3 (thermite 200ae263) | 58/58 | 4/4 |
| d1258f6 (thermite c5c1fd98) | 58/58 | 4/4 |

52 pass and 6 have the expected out-of-v1 result. No design or engine gaps. The separate plugin-load
comparison improved from 16/20 to 19/20 at `d1258f6`, then **20/20** after the host parser began
naming the missing closing parenthesis in `import-broken`. All 20 are required in `parity/passing.txt`.
Cloudflare `builds.DeployHook` also matches on plan, refresh and destroy against its fake.

[Release timings and peak RSS](workers/bridge.md#release-comparison-on-67404d3) compare the same runtime before
and after moving the eval world and sharing type data.

## Plugin test and plugin fake

Run `node blood/parity/parity.mjs --only plugintest/ --blood blood/out/thermite` to use the checked-in
comparisons. The standalone fake listens on loopback. A test against a fake dispatches its calls inline,
including in quick mode, so the test environment, fake state and crash switch stay together.
The ordinary apply pool still runs independent work concurrently.

Run `node blood/concurrency/plugin-test.mjs blood/out/thermite` for the fake isolation and signal checks
and `node blood/concurrency/test.mjs blood/out/thermite` for ordinary parallel apply and recovery.
All 75 comparisons match with PsychoScript `ec1dab8`. See [the plugin test report](workers/plugintest.md) for coverage.

## By area

Last full tape run (65a2394). The targeted plugin-load rerun above supersedes its bridge row.

<!-- parity:begin -->
| Area | Cases | Same | Parity |
|---|---:|---:|---:|
| apply | 188 | 188 | 100% |
| bridge | 20 | 11 | 55% |
| cli | 15 | 15 | 100% |
| crash | 19 | 18 | 95% |
| destroy | 81 | 81 | 100% |
| fetch | 150 | 150 | 100% |
| plan | 226 | 226 | 100% |
| project | 101 | 101 | 100% |
| reference | 2 | 2 | 100% |
| refresh | 24 | 24 | 100% |
| scaffold | 47 | 47 | 100% |
| schema | 12 | 12 | 100% |
| source | 5 | 5 | 100% |
| tape | 2 | 2 | 100% |
| vault | 12 | 12 | 100% |
| **all** | **904** | **894** | **99%** |
<!-- parity:end -->

## On the runtime, without tapes

This is the expanded 540-case run on **67404d3**, before the d1258f6 update. It uses the release Rust
reference and the integrated Blood binary, with no extra fake-ID or fingerprint masks. The earlier
436/438 [worker run](workers/bridge.md) used those masks and fewer cases. The 16 apply differences
were in stdout. Nine crash cases differed in output, journal snapshots or exit status; one saw SIGTERM
instead of the expected SIGKILL. These are comparison differences, separate from the scenario assertions above.
The companion tape run stopped during setup of 10-3, so it did not replace the last full tape table.

<!-- parity-real:begin -->
| Area | Cases | Same | Parity |
|---|---:|---:|---:|
| apply | 188 | 172 | 91% |
| crash | 19 | 10 | 53% |
| destroy | 81 | 81 | 100% |
| plan | 226 | 226 | 100% |
| refresh | 24 | 24 | 100% |
| tape | 2 | 2 | 100% |
| **all** | **540** | **515** | **95%** |
<!-- parity-real:end -->

## By module

"Tape" means the comparison replays the Rust runtime’s recorded calls. The native comparison above executes JavaScript.

| Rust | Blood | State |
|---|---|---|
| `thermite/src/main.rs` (arguments, usage, help, version, exit codes, the human views) | `cli.blood`, `render.blood`, `main.blood` | ported; `cli` 15/15, `reference` 2/2 |
| `diag.rs`, `util.rs`, `value.rs`, `labels/text.rs` | `diag.blood`, `util.blood`, `value.blood`, `labels_text.blood` | ported, with their unit tests |
| serde_json (output and errors) | `pkg/jv` | ported, checked against serde_json 1.0.157's own output |
| `thermite/src/config.rs`, `builtin.rs`'s `include_str!`s | `config.blood`, `embedded.blood` (generated) | ported |
| `store.rs`, `project.rs`, `stage.rs`, `engine.rs` (opening a stack, status) | `store*.blood`, `project.blood`, `stage.blood`, `engine.blood` | ported; `project` 101/101 (init, lock of local and shipped sources, stage new/ls/rm, rename, backend set, status, abort) |
| `secrets.rs`, `handles.rs` | `vault.blood`, `handles.blood`, `secret_cmd.blood` | ported; `vault` 12/12; Rust reads what Blood seals |
| `spec.rs`, `plugin.rs`, `schema.rs`, `timeouts.rs`, `builtin.rs` | `spec*.blood`, `plugin*.blood`, `serde.blood`, `schema*.blood`, `timeouts.blood`, `builtin.blood` | ported; `schema` 12/12; every plugin folder of the repository reads as Rust reads it; the native compiler checks JavaScript at load |
| `scaffold/` | `openapi.blood`, `scaffold*.blood` | ported; `scaffold` 47/47 |
| `source.rs`, `typescript.rs`, `eval/site.rs` (oxc) | `js_lex.blood`, `js_parse.blood`, `js_stmt.blood`, `js_type.blood`, `source.blood`, `site.blood`, `typescript.blood` | ported; agree with Rust on the repository's 1,249 files and 405 inline and mutated cases |
| the runtime (psychoscript) | `runtime/` (the seam), `tape*.blood` (the scripted fake), `crates/thermite-engine/src/tape.rs` (the recorder) | native by default, replay with `THERMITE_RUNTIME_TAPE` |
| `eval/`, `labels/`, `driver.rs`, `planmode.rs` | `eval.blood`, `eval_calls.blood`, `eval_declare.blood`, `eval_read.blood`, `eval_hooks.blood`, `labels.blood`, `crossing.blood`, `vm.blood`, `driver.blood`, `planmode.blood` on `runtime/` | ported (tape): every plan, refresh and destroy case replays with no divergence |
| `plan.rs`, `resource.rs`, `model.rs`, `value.rs`, `engine.rs` (plan, recipes) | `plan.blood`, `plan_cmd.blood`, `resource.blood`, `model.blood`, `value.blood`, `recipes.blood` | ported (tape): the examples and every plan step of the scenarios |
| `refresh.rs`, `apply/destroy.rs` | `refresh.blood`, `destroy.blood` | ported (tape) |
| `apply/` (apply itself), `crash.rs` | `apply.blood`, `apply_drive.blood`, `apply_change.blood`, `apply_run.blood`, `crash.blood` | ported (tape): the examples' applies, every apply and deploy step of the scenarios, and every crash point (the process killed, its journal and the recovery) |
| `fetch.rs`, `archive.rs` | `fetch.blood`, `archive.blood`, `project_fetch.blood`, `pkg/http`, `pkg/tls` | ported; `fetch` 150/150: HTTPS through Blood's `pkg/http` and `pkg/tls` (TLS 1.3 only, no proxy), gzip through `std.compress`, the tar reader of its own |
| `plugintest/` | `plugintest*.blood` | [Plugin test and plugin fake](workers/plugintest.md): full local cases, in-process fakes and the standalone loopback server. |
