# Historical measurements: maintainability

These figures predate the single-host workflow. “Legacy” identifies the retired host.
To inspect or reproduce the original comparisons, use a separate clean checkout:
`git checkout --detach b0138cf6fc35df42416e8f96bcf27006b960d335`, then follow
`blood/maintainability/README.md` there. The measured source revisions are recorded below;
the checkout contains the harnesses and their original toolchain instructions.

## Snapshot 53dfaa88c3236c8d8b0a2ebb795c290e1d23e222

The original snapshot reported 367/438 real-runtime cases passing. The paired
surface including support used 28% more lines and 61% more bytes in Blood.
These are implementation sizes, not complexity or language scores.

| Module | Legacy lines | Blood lines | Legacy bytes | Blood bytes |
|---|---:|---:|---:|---:|
| JSON | 0 | 704 | 0 | 26050 |
| apply | 2059 | 1748 | 75040 | 91888 |
| archive | 194 | 331 | 6777 | 13337 |
| builtin | 110 | 61 | 2820 | 2759 |
| cli | 759 | 453 | 29330 | 21053 |
| crash | 72 | 71 | 1983 | 2786 |
| diag | 91 | 133 | 2820 | 4817 |
| driver | 350 | 213 | 11437 | 11786 |
| engine | 448 | 384 | 15420 | 19297 |
| eval | 3204 | 2284 | 113861 | 115721 |
| fetch | 197 | 197 | 6932 | 9935 |
| labels | 584 | 668 | 21411 | 26809 |
| model | 151 | 240 | 3975 | 7209 |
| plan | 816 | 634 | 28556 | 30248 |
| planmode | 20 | 8 | 837 | 608 |
| plugin | 657 | 1097 | 22193 | 47974 |
| project | 656 | 862 | 26389 | 44690 |
| refresh | 506 | 361 | 18390 | 16653 |
| resource | 223 | 157 | 7562 | 7700 |
| runtime | 0 | 729 | 0 | 28460 |
| scaffold | 864 | 1025 | 33694 | 46739 |
| schema | 206 | 144 | 6946 | 6869 |
| secrets | 359 | 778 | 12267 | 32573 |
| source | 1179 | 3692 | 43619 | 150702 |
| spec | 588 | 551 | 22207 | 24619 |
| stage | 180 | 135 | 6222 | 7441 |
| store | 580 | 1099 | 19143 | 51706 |
| tape | 388 | 1105 | 14406 | 46045 |
| timeouts | 94 | 122 | 3063 | 4951 |
| unported | 3150 | 45 | 111222 | 2734 |
| util | 176 | 160 | 5370 | 5355 |
| value | 129 | 139 | 4051 | 5000 |
| Ported incl. support | 15840 | 20285 | 566721 | 911780 |

The snapshot counted nonblank non-comment lines and UTF-8 bytes without
newlines, excluding tests, generated code and vendored packages. Without
JSON, runtime and tape, totals were 15,452 vs 17,747 lines and 552,315 vs
811,225 bytes. Removing source too: 14,273 vs 14,055 lines and 508,696 vs
660,523 bytes. The legacy dependency inventory contained 16 direct names
and 162 reachable external package/version pairs. Blood had four vendored
packages (including manifests and bundled tests):

| Package | .blood files / bytes | C files / bytes | Refresh work |
|---|---:|---:|---|
| http | 13 / 344019 | — | Blood v0.0.2, reapply User-Agent patch; tests omitted |
| tls | 25 / 430471 | 1 / 16106 + 1344 header | same tag; AES-GCM FFI; tests omitted |
| psychoscript | 35 / 3413760 | 1 / 38484 | C trampoline, keep the fuzz helper |
| regex | 16 / 703087 | — | remove upstream test batch |

## Feedback after an edit

[Recorded Blood diagnostics](feedback.json). Ryzen 9 9900X, Linux, Blood
0.0.2 `cafc379c`, five warm edits, milliseconds median (min–max). The
legacy check covered the engine library; Blood checked 8,561 items including
vendored code. The workflows differ in scope. A subsequent file-scoped
Blood check of 18 items took 105 ms median (97/113/104/109/105 ms).

| Workflow | Check | Test after check | Edit → both green |
|---|---:|---:|---:|
| Legacy | 1,021 (962–1,607) | 2,085 (2,012–3,453) | 3,106 (3,018–5,060) |
| Blood | 5,355 (4,647–7,065) | 336 (306–761) | 5,661 (4,969–7,827) |

Primary spans and single-run diagnostics (milliseconds):

| Change | Legacy | Blood |
|---|---|---|
| Initialize u64 with false | E0308, 85:26, 888; expected/found, no patch | type_mismatch, 114:22, 6,300; same types, null fix |
| Misspell create as creat | E0609, 35:14, 760; shows corrected field | unknown_field, 31:5, 5,564; lists the three fields, fix repeats list |
| Drop clone on defaults.create in merge | E0507, 50:44, 728; identifies shared reference and shows field clone | accepted, 5,585; no diagnostic |
| Remove Adopt arm in model | E0004, 28:15, 861; names Adopt and sketches arm | non_exhaustive_match, 10:5, 7,435; names Adopt and remedy in message, null fix |
| Access clock in pure parser | accepted, 977 | service_wiring, 114:22, 6,475; names std.sys.Time and provider/signature alternatives |

The clock probes exercise access, not equivalent clock values. Keep the parser pure by
passing inputs instead. A missing clone is context-sensitive: in a second Blood probe,
returning `t.create` directly from `Timeouts.of` instead of `t.create.clone()` **did**
give `moved_read_param` at 35:39. Do not infer a general lack of checking, an implicit
copy, or a runtime defect from the accepted conditional expression. The installed
compiler also accepted `let mut total` and `out.len()` on str in this file; a style
guide is not a sound basis for emitting errors.
