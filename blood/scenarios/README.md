# Scenario acceptance

Run with Node 22+ and a built Blood binary. No package install, Rust runner, prior state, or tapes are needed.

```sh
node blood/scenarios/run.mjs --bin "$PWD/blood/out/thermite"
node blood/scenarios/run.mjs --bin "$PWD/blood/out/thermite" 10-operations
node blood/scenarios/run.mjs --results scenarios/RESULTS.md
```

`--bin` defaults to `blood/out/thermite`. The optional filter is a scenario path substring or exact ID (also `--only`). The runner copies each selected project and its local plugins to `--work` (default `target/scenarios`), replacing that ID's previous directory. It runs lock, stage creation and the scenario commands there. Use distinct work directories for independent runs. `--results` replaces the marked tables in an existing Markdown file, relative to the repository root. Use it on the full suite.

Each scenario has its own loopback server using `../parity/fakecloud.mjs`. Its responses include injected failures and crash instructions; it delays replies for latency rules. A crash step requires the actual child to die by SIGKILL. Timeouts are failures. A deploy runs up to six applies, then checks convergence with another apply that must do nothing. The probe and background commands do not count toward the reported apply count.

`<work>/results.json` records verdicts and grading problems separately. The 58 scenarios include 52 `passes` and six `out-of-v1`: all six must meet their assertions too. Four `00-` model checks are counted separately. Any grading failure makes the command exit nonzero. Inspect `<work>/<id>/trace.jsonl` for the commands and `<work>/<id>/fake-cloud.json` for the fake's state. Keep work directories local: they include test secrets and keys.

For the API benchmark, `--scenarios <tree>` supplies a different tree including `plugins/`. `--loose-lines` grades locations by file. `--feedback` instead writes `<work>/feedback.json` with condensed command output, skips injected chaos, sleeps, joins and aborts, and runs background commands in place. Feedback is for editing programs; always grade separately.
