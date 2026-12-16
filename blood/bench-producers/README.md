# Producer lookup in Blood

From the repository root, with Python 3.10+ and [the pinned Blood toolchain](../CONTRIBUTING.md):

```sh
source blood/scripts/toolchain.sh
mkdir -p ~/.cache
flock ~/.cache/thermite-retire.lock python3 blood/bench-producers/run.py
flock ~/.cache/thermite-retire.lock python3 blood/bench-producers/run.py --prefix-only --baseline 48c1f6b2
flock ~/.cache/thermite-retire.lock python3 blood/bench-producers/run.py --mixed --rounds 15
```

The default run compares the current `thermite.PassState.producers` lookup
with the earlier scan from `5694b42b` in `scan.blood.inc`. Both build against
the actual model entries, with unrelated state omitted. `--prefix-only` and
`--mixed` skip the quadratic scan. `--baseline REV` adds a previous Blood
prefix implementation extracted from local Git history. Use `--cpu N` to
pin measurements to an available Linux CPU.

One warmup, then eight measured rounds by default, rotating the order.
Standalone binaries and raw `samples.csv` (`mixed.csv` for mixed inputs)
are in `target/bench-producers/`. Round zero is excluded from summaries.

Each size builds N planned entries in ascending order (`stack/component:fake:node-100000` onwards), then
looks up each key with `.host` appended, in order. No deferred entries, misses or competing path prefixes.
Only lookup, result ownership/drop and checking that each result is exactly the expected singleton are timed.
The runner rejects any mismatch. This measures producer resolution alone, not host or VM throughput.

`--mixed` writes `mixed.csv`. Python generates shared TSV inputs and expected ordered answers before the
binaries run. Each workload uses 12,000 sorted planned keys and 12,000 seeded random queries (seed 42).
`random` mixes hits and non-separator near misses. `paths` nests four overlapping keys per base under
Unicode names with dots and brackets. `deferred` mixes planned hits/misses with exact and nested reads
from 256 overlapping IDs, including multiple producers. All variants check every result inside the timed loop.
The CSV's hits column counts **correct answers**, including misses. Parsing and graph construction are excluded.

[Historical measurements and reproduction](HISTORY.md).
