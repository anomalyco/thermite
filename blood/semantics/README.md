# Blood plan semantics

From the repository root, with Node and the Blood CLI:

```sh
node blood/semantics/run.mjs --blood blood/out/thermite
node blood/semantics/run.mjs --blood blood/out/thermite --only entries-value --verbose
```

`--blood` defaults to `blood/out/thermite`. `--only` selects a case by name.
`--verbose` prints its source and plan. A failed assertion prints the case name
and difference, the remaining cases run, and the command exits 1.

The runner creates a temporary project under `blood/out/tmp` (or `THERMITE_SCRATCH`).
The supplied CLI locks the local `edge` plugin, creates `dev`, and sets a fresh
synthetic secret from stdin. For `state-*` it also creates `seeded`, applies only
the API service, checks convergence, and verifies that plans use the resulting
state serial. The driver returns fixed local data. Each case runs `plan --json`
on the real VM with an isolated home and no tape. The runner removes the project
on exit. No second binary, prebuilt state, cloud account or stored secret is needed.

## What the 49 cases check

`cases.mjs` declares the expected behavior for each program. The helpers construct
expected changes, cuts, previews, read pins and diagnostics from the fixture and
case inputs, not from the plan being graded. The assertions cover exit status,
stderr, stage, plan digest format, completeness, summary, ordered changes and
dependencies, props, outputs, pins, cuts and diagnostics. The secret handle must
carry the fingerprint returned at setup. Read pins hash the fake's expected answer.
There are no plan snapshots or exceptions for known failures.

- `entries-value` must preserve a pending field under a fixed key and the dependency
  on its producer. `entries-key` must cut for a computed key.
- `switch` requires a plain cut at the switch, without previews. `comparison-place`
  requires two boolean previews at the comparison line. Repeated questions share
  one assumption.
- `destructure-pending-list` and `destructure-rest` require a plain iteration cut
  at the destructuring site (design §1.5). `pending`, `list-json` and
  `destructure-known-list` check that indexing, JSON and destructuring an ordinary
  array containing a pending field still flow as data.
- `state-output` and `state-id` check that known values still carry their origin:
  the service depends on the API, and an ID derived from its host is rejected.

## Earlier evidence

The same 49 programs, stages and names were used in the original differential
runs. These counts are historical; the standalone runner grades all 49 directly.

| PsychoScript revision | Matched | Intentional iteration cuts | Failures |
| --- | ---: | ---: | ---: |
| `65a23948` | 40 | 2 | 7 |
| `67404d39` | 44 | 2 | 3 |
| `d1258f6` | 47 | 2 | 0 |

`67404d39` fixed optional computed access and comparison sites (`optional-field`,
`comparison-place`, `repeat-comparison`, `read-preview`). The remaining
[three regressions reported on #386](https://github.com/anomalyco/psychoscript/pull/386#issuecomment-7643339392)
were the two `Object.fromEntries` cases and `switch`. The two iteration cuts
count as passes: an `E_PROGRAM` error for pending-list destructuring fails.
