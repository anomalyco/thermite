# End-to-end Blood CLI benchmarks

Linux, Node 22+, cc, and a clean checkout. From the repository root:

```sh
mkdir -p blood/out
node blood/bench/run.mjs --blood /absolute/path/to/thermite \
  --only startup,small,plan-10,noop,changed,refresh --runs 3 > blood/out/smoke.json
```

`--blood` accepts an existing optimized Blood CLI. The report records its
path and SHA-256 separately from the fixture checkout revision. For a local
build with compiler provenance, install Blood and its matching standard
store as in [CONTRIBUTING.md](../CONTRIBUTING.md), then:

```sh
export PATH="$HOME/.local/blood:$PATH"
node blood/bench/build.mjs
node blood/bench/run.mjs > blood/out/current.json
```

The optimized build uses `flock ~/.cache/thermite-retire.lock` internally.
`BLOOD` can name the compiler. `blood/out/bench/build.json` records HEAD,
compiler version, command and binary hash. The runner verifies HEAD and
binary hashes before and after. Scratch is under `blood/out/bench`.

## Comparing a change

Save a previous optimized Blood binary outside the build output. Use a
compatible CLI version, the same compiler and the same CPU set. A single
checkout provides plugins and programs for both binaries.

```sh
previous=/absolute/path/to/previous-thermite
node blood/bench/run.mjs --baseline "$previous" --only aws-distinct,aws,changed,apply-145 --runs 5 > blood/out/local.json
node blood/bench/run.mjs --baseline "$previous" --only changed,apply-145 --delay 10 --runs 5 > blood/out/delayed.json
```

Use `--blood` with `--baseline` to supply both binaries. Keep the JSON and
check the exit status and spread. Compare the two AWS inputs separately:
identical props allow reuse of pure plan results. For apply inspect CPU,
wall time, RSS, checkpoints and request overlap. Run recovery checks after
scheduler or store changes before interpreting fewer checkpoints as a win.

## Separating first-use costs

Every sample starts a new CLI process. For plan workloads, `--plan-setup fresh`
(default) starts without a project key or a plan. `key` seeds a random project key
but no saved plans. `repeat` also retains the saved plan. To isolate the cost of
declaring unused outputs, change only the scratch plugin schema before locking:

```sh
for setup in fresh key repeat; do
  node blood/bench/run.mjs --blood blood/out/thermite --only small,plan-10,plan-100,plan-1000 \
    --plan-setup "$setup" > "blood/out/$setup.json"
done
for n in 1 2 3 4 5 6; do
  node blood/bench/run.mjs --blood blood/out/thermite --only plan-1000 \
    --plan-setup key --outputs "$n" > "blood/out/outputs-$n.json"
done
```

## Inputs

- `startup`: fresh process through exit (`--version`).
- `small`: cold CLI through a complete one-file plan using `thermite:file`.
- `plan-10`, `plan-100`, `plan-1000`: independent VPC creates using the
  scenario plugin and its loopback fake.
- `aws-10`, `aws`: the full AWS plugin, 10 and 100 S3 bucket creates in a
  plan with identical props. `aws-distinct` uses 100 different tag values
  so the plan hook cannot reuse a result across buckets.
  Only identity reaches HTTP: signed GetCallerIdentity against local
  fake STS. No AWS apply. Children get an isolated home, synthetic credentials,
  local endpoint overrides and an explicit environment without tape variables.
- `noop`, `changed`: apply over ten deployed VPCs; either no changes or ten
  in-place tag updates. `refresh`: check ten deployed VPCs, each in a distinct
  fake region so identity caching cannot change the number of calls.

The current CLI locks and stages each project once and seeds deployed cases by applying.
Each sample restores that snapshot, including the fake, to the same path.
No setup or validation time is charged. With a baseline the binaries alternate
first place; seven runs per binary by default. `--only` takes comma-separated case names,
`--runs` sets the run count and `--timeout` bounds each CLI in seconds
(default 300). Neither the OS page cache nor the CPU is reset. Run on an
idle machine for comparisons; one run is useful only as a correctness probe.

## Reading the JSON

An apply's `checkpoints` counts state serial increments for each run. An
apply with changes must advance the serial for at least an intent and a
completion, keep the preceding serial in the backup, and report the final
serial on disk. A no-op must leave state unchanged. Compare checkpoint
counts separately: a scheduler can persist independent changes together.

The tiny C launcher measures monotonic time from before fork through wait4
and Linux peak RSS in KiB of the CLI, excluding Node and the fake server.
Wall time includes program execution, local HTTP, serialization and writes.
`binary_bytes` is file length. Each metric includes raw values in run order,
median, min and max under `blood`. With `--baseline`, the report also includes
`baseline`, `current_over_baseline` and `result` (lower wins,
exact equality ties). These are descriptive comparisons, not significance
tests. There is no combined score.

An exit failure, timeout, stderr, incomplete plan, wrong work or mismatch
invalidates the **whole case**: `valid: false`, reason, no metrics, nonzero
runner exit. The remaining cases still run. The checks cover resource keys,
actions, persisted plans, apply events and outcomes, state, fake contents,
API call multisets and refresh coverage. Compare across every invocation
against the first validated current result, ignoring concurrent event/log order
and generated apply run IDs. Evaluation rounds depend on scheduling and
are reported separately. `work_sha256` fingerprints the checked result within
this run; separate fixture creation can assign different fake IDs.

## Apply profiles (Linux)

`apply-145` is the fixed slice of 10-3 in `scale.js`: one VPC,
three seeded zones, 16 subnet/table/association triples per zone. No chaos.
Check each edge using actual IDs before comparing by logical key: the fake
assigns IDs in request order. `changed` is the ten-update fixture above.

```sh
node blood/bench/build.mjs --profile
node blood/bench/run.mjs --profile --only changed,apply-145 > blood/out/profile.json
node blood/bench/stacks.mjs blood/out/profile.json
node blood/bench/run.mjs --profile --only changed,apply-145 --delay 10 > blood/out/latency.json
```

Profile builds use `~/.cache/thermite-retire.lock`, separate optimized
Blood `--symbols` output and a separate manifest. Keep that binary in place
while reading stacks. Requires `perf` with userspace `cpu-clock` access.
The current CLI runs under `perf record` with DWARF stacks; all measured
CLIs load a libc observer that calls the real `fsync` and reports cumulative
wall time and count. Profiling defaults to one run per binary, emits validated raw
samples and paths to `perf.data` files, and awards no wins. Sample groups
are inclusive and can overlap. Use `perf report -i <path>` for individual
stacks. Files stay in `blood/out/bench/perf-*` until removed.

All runs record CPU milliseconds (user + system from wait4) and API request
count, peak requests being handled, and summed server handling time in ms.
`--delay N` adds N ms to each measured response, never to setup. Request
handling includes this delay and overlaps under concurrency; the sum isn't
time blocked in the client. Use an ordinary build and run for comparisons.

[Historical measurements and reproduction](HISTORY.md).
