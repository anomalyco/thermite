# Historical measurements: bench-producers

These figures predate the single-host workflow. “Legacy” identifies the retired host.
To inspect or reproduce the original comparisons, use a separate clean checkout:
`git checkout --detach b0138cf6fc35df42416e8f96bcf27006b960d335`, then follow
`blood/bench-producers/README.md` there. The measured source revisions are recorded below;
the checkout contains the harnesses and their original toolchain instructions.

## Original sample (48c1f6b2)

Ryzen 9 9900X, CPU 17, Blood 0.0.2 `cafc379c`. Shared machine.
Milliseconds, median [min–max] across eight measured rounds.

| N | Legacy scan | Blood scan | Legacy prefix | Blood prefix |
|---:|---:|---:|---:|---:|
| 1,000 | 4.771 [3.991–9.606] | 16.450 [11.200–40.445] | 0.135 [0.097–0.177] | 0.465 [0.358–4.688] |
| 3,000 | 42.416 [33.515–70.426] | 146.205 [111.860–282.481] | 0.397 [0.324–0.535] | 1.401 [1.178–4.340] |
| 6,000 | 216.622 [166.179–266.782] | 501.957 [420.581–829.900] | 0.917 [0.715–6.188] | 3.892 [2.682–9.006] |
| 12,000 | 1195.588 [965.329–1745.516] | 2213.631 [1966.576–2479.332] | 2.473 [1.921–5.799] | 10.908 [7.698–19.097] |

## Indexed lookup follow-up (6f9699d2)

Same machine, 15 interleaved rounds, milliseconds median [min–max].
The previous Blood implementation was extracted from `48c1f6b2`.

| Workload | Blood at 48c1f6b2 | Blood optimized | Legacy prefix |
|---|---:|---:|---:|
| Ordered 1,000 | 0.463 [0.350–4.566] | 0.128 [0.095–3.000] | 0.106 [0.074–0.147] |
| Ordered 3,000 | 1.314 [1.166–4.339] | 0.439 [0.323–3.352] | 0.363 [0.256–0.420] |
| Ordered 6,000 | 5.265 [2.584–8.183] | 0.929 [0.707–5.065] | 0.890 [0.619–3.742] |
| Ordered 12,000 | 12.992 [6.496–15.797] | 2.665 [1.630–8.120] | 2.297 [1.441–5.405] |
| Random | 9.583 [5.479–14.811] | 4.879 [3.308–7.995] | 3.204 [2.492–3.890] |
| Paths | 17.634 [11.295–21.562] | 5.020 [3.976–6.739] | 6.103 [4.625–7.330] |
| Deferred | 11.602 [6.725–13.874] | 4.155 [2.905–5.088] | 9.594 [6.052–11.937] |

The optimized implementation checks the immediate predecessor on a prefix miss
and searches deferred IDs in sorted order. The legacy comparison tried each
planned prefix and scanned deferred ancestors, so the paths and deferred
results include algorithm differences.

### What the profiles showed

In isolated `perf stat` probes (30 passes over 12,000 ordered queries, whole-process user instructions),
the previous Blood prefix used 1.94B instructions, changing only the comparator to `std.text.cmp` used
856M, and an exact search with the comparison inlined used 666M. A diagnostic index-only version
checking the borrowed key used 540M. It changes the result contract, so every reported benchmark above
still returns an owned result. The mixed profile (12 passes per input) went from 1.75B to 1.40B
instructions when checking the predecessor before probing more prefixes.

Blood 0.0.2 rejected both `entries.view_of().binary_search_by(...)` and `partition_point(...)` in a
helper capturing `key` when the caller passed `reference[0..end]`: `view_escapes` even though the helper
returns only an index. Allowing a non-escaping comparator capture of a borrowed substring here would
make the standard helpers usable without a copy. An `@inline` helper calling a comparator closure at
two sites also fails `block_expand`; keeping the append shortcut outside the search loop avoids it.
