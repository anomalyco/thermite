# Blood regression checks

From the checkout root, with Node 22.16+ and a built Blood host:

```sh
blood/parity/check.sh blood/out/thermite
```

The command uses the real runtime, local files and loopback fakes. It needs no reference
executable, recorded project bundle, tape playback, provider account or Docker daemon.
Scratch lives under `blood/out/tmp`. A failed assertion, missing held case or unmatched case
fails the gate.

## What is checked

The scheduler writes the running marker with the first ready intents. The
23 example and project fixtures that previously expected a separate write
now expect one fewer serial increment, including in the preceding backup.
Keep those values exact for these deterministic cases.

- `parity.mjs` runs 519 non-scenario cases. Blood creates the test projects from the fixture
  recipes. The expected answers to the commands under test come from 499 historical goldens
  and 20 independent plugin-load checks. This includes the 150 archive/fetch cases, 101
  project cases, 75 plugin-test and fake-server cases, CLI, scaffold, schema, source,
  vault, reference and the examples. The two cases named `tape` now run their plans directly.
- The historical plugin-load cases had no JSON goldens. `bridge.mjs` checks the early errors
  documented in [the bridge report](../workers/bridge.md), including the diagnostic code,
  file and fix. For successful loads it computes hashes from the original plugin bytes and
  checks the returned pins. Synchronous modules allow a top-level return.
- The historical example recordings omitted each random project ID and key. The exact
  old tapes cannot drive freshly initialized projects. `examples.mjs` verifies plan hashes
  from saved content, destroy hashes from the input rows, and generated values against state.
  It compares repeated references consistently across stdout and captured files. Parallel
  changes can take different numbers of passes and journal writes: check serials against
  the local journal and backup, bound the passes and compare the operations. Old masked IDs
  cannot be recovered from the goldens. This is a contract check, not byte-for-byte replay.
- [Recovery](recovery.md) runs 10-2, 10-3 and 10-5 through SIGKILL and checks each host
  checkpoint and fake mutation log. `effect-window.mjs` injects the failure between
  delivery and the resource put, then checks a changed trigger, another key and a no-op.
  The gate also runs the comparator's unit tests.

## Focused runs

```sh
node blood/parity/parity.mjs --only 'plugintest/' --diff
node blood/parity/parity.mjs --only 'fetch/' --diff
node blood/parity/parity.mjs --recovery --keep
node blood/parity/effect-window.mjs blood/out/thermite
node blood/parity/drivers.mjs github --only named
```

`--blood <path>` overrides the default `blood/out/thermite` for the harness and drivers.
`--case-list <file>` takes exact area/name IDs, one per line. The standalone harness
fails on an empty selection. `--keep` prints the scratch directory for inspection.

## Historical coverage boundary

The 460 scenario command comparisons (194 plan, 168 apply, 70 destroy, 9 refresh,
19 crash) remain in the archive. 354 JSON files pin the pre-receipt fake. The rest also
depend on setup that was never recorded with the tapes. Replacing a plugin hash would
not reconstruct project IDs, keys, pending intents, generated outputs or plan preimages.
Run the scenario suite separately for the current `scenarios/*/*/scenario.json` assertions.
This gate adds the three recovery audits above; it does **not** claim full historical
transcript equivalence for the 460 cases.

For archaeology, `--reference <bin>` (legacy `--rust`) selects a separately supplied
compatible CLI. Add `--real` for direct comparison without the original tape protocol.
See [real-25.md](real-25.md) for the earlier results. For a tape-capable reference,
`--record --bundle <fresh-dir>` stores starting fixtures alongside results and tapes;
replay with the same selection and `--bundle <dir>` alone. Keep bundles local: they
contain state and local test keys. The standalone gate never updates expected output.
