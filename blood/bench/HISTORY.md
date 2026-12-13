# Historical CLI measurements

The former paired-host harness and original instructions are in a separate
checkout at `git checkout --detach b0138cf6fc35df42416e8f96bcf27006b960d335`.
See `blood/bench/README.md` there for the runner, and `blood/workers/bridge.md`
for the inputs and caveats of the earlier release comparison below. Its AWS
fixture differs from the bucket workloads in the current benchmark.

Both Blood builds used runtime `67404d3` and the in-place hooks of `53dfaa88`.
The first used the `53dfaa88` host; the second moved World and shared the
indexed plugin types (integrated at `200ae263`). Three fresh CLI processes
per binary per workload, rotating order, on a loaded machine. “Legacy” is
the retired host. The timings are historical observations, not gates.

| Workload | Legacy release | Blood before | Blood after |
|---|---:|---:|---:|
| AWS plan, median wall / peak RSS | 0.759 s / 272 MiB | 16.465 s / 1,662 MiB | 0.961 s / 352 MiB |
| 145-resource apply, median wall / peak RSS | 2.416 s / 37 MiB | 22.228 s / 28 MiB | 31.715 s / 22 MiB |

AWS: `plugins/aws/tests/apigateway.ApiKey.js` on copies of one freshly locked project, the reference serving
the plugin's local fake. All nine JSON plans were byte-identical, with five creates.

Scale: a fixed-size slice of 10-3, one VPC and 16 subnet/table/association triples per zone in three zones.
Same seeded availability zones and a fresh local fake cloud per run, no chaos or kill. The original scenario
declares 299 resources and its post-crash recovery count varies. All nine runs converged with 145 applied.
Blood's wall times were 22.16/200.97/22.23 seconds before and 31.72/34.53/24.46 after. The memory reduction
also holds here, but this run does not demonstrate a latency win for apply.
