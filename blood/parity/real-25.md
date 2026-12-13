# Native parity: 25 reruns on d1258f6

The exact original 16 apply and nine crash IDs are in [real-25.txt](real-25.txt), in table order.
Two complete runs on Apollo with the same existing binaries copied from romulus (Blood SHA-256
`f9a9d1f0c31b25e99800c344f9dff1629f221008ff27bf2a4a50e1e7c3fd4d00`, frozen release Rust
`9e426407e7fc56618342adfdb9010d4de73d5b1c9e8fe9ae650c6135fbab97e0`), no recording or replay.
Each run matched 3/16 apply and 2/9 recovery by the existing comparison. No new masks.
These are pre-integration results: rerun after scheduler or store changes.

## Historical comparison with an external reference

The current single-host checks are in [recovery.md](recovery.md). Run the receipt probe with
`node blood/parity/effect-window.mjs blood/out/thermite`. The following comparison requires
a separately supplied reference executable with the original CLI and tape protocol.

Use absolute paths to the two binaries under comparison. `--keep` prints a scratch directory under
`blood/out/tmp` and saves raw commands, state (including backups and locks) and fake-cloud snapshots
in `steps/<case>-{rust,blood}/<command number>/`. Remove that directory after inspection.

```bash
rust="${REFERENCE_BINARY:?set REFERENCE_BINARY to the external baseline}"
blood="$PWD/blood/out/thermite"
args=(--reference "$rust" --blood "$blood" --real --keep --diff --case-list blood/parity/real-25.txt)
node blood/parity/parity.mjs "${args[@]}"
# Or use a line number from the table, e.g. #24:
node blood/parity/parity.mjs "${args[@]}" --only "$(sed -n '24p' blood/parity/real-25.txt)"
# Target the effect/receipt window without needing the 299-resource workload:
node blood/parity/effect-window.mjs "$rust" "$blood"
# Original fixture setup and recovery with the reference tape:
node blood/parity/parity.mjs --rust "$rust" --blood "$blood" --only 'crash/scenario 10-operations/3-long-creates-throttling step 2'
```

The window probe originally printed `effect → effect → create` on both hosts. The shared fake
driver now records an acknowledged `fake:RunEffect` in cloud data under the create nonce (D45)
until `fake:PutResource` succeeds. A transient refusal of the put gives `effect → create`.
The probe also checks a changed trigger, a second key and a no-op apply. This is not atomic
delivery: a crash before the receipt is written still replays the effect (D28, scenario 01-3).
Updates have no create nonce.

## Reading the outcome comparison

With `--real --rust`, the harness reports a second count for apply and crash cases, even
without `--keep`. The strict report, exit policy and published table still use the original
comparison. Run `node --test blood/parity/outcomes.test.mjs` to check the comparator.

- Each command is a boundary. Check the local state serial against its predecessor in `.bak`
  and the command's JSON. A grouped write can advance the journal fewer times. Compare the
  checkpoint reached, including rows, pending intents, outputs and the previous snapshot.
- A new plan must hash to its own ID before replacing its base serial with the corresponding
  checkpoint. The digest excludes `$reads`; the comparison still includes their contents.
  An incomplete apply's `next` can be based on the backup just before the terminal write.
  A destroy uses the digest of its input rows' delete markers and starting serial.
- A newly allocated fake ID follows its cloud resource through references and read pins.
  Random plugin values follow their producing row and output field. Unproved differences,
  including derived secret fingerprints, stay visible.
- A crash must reach SIGKILL. Compare the interrupted state and each later command separately,
  including exit codes, fake-cloud documents, counters and the ordered mutation log per
  physical resource. Equal final resource counts alone cannot hide a repeated effect.
  A difference names the step and first differing path per observation. It can reflect a
  different schedule; it doesn't establish which implementation is wrong.

## Classification

`=` means the harness comparison matched, `≠` differed, first/second run. For diagnosis, compare
the **delta** from `fixture-<fixture>/fake-cloud.json`, not the whole log (setup can issue effects).
Count writes by kind, logical key, physical name and target, including multiplicity. Check resource
versions and props, and compare final rows, pending intents, outputs, dependencies and targets. Trace
each changed generated ID back to the same resource in each cloud before following its references.
The fake assigns IDs in arrival order and derives secret bytes from ID, field and version. This
explains changed fingerprints, not arbitrary changes to secret-bearing fields. Check at the kill,
after recovery and after the no-op apply. Every `.bak` inspected was the preceding state serial.

| # | Case (step) | Runs | Evidence and classification |
|---:|---|---|---|
| 1 | stacks shared → app | ≠/≠ | Random ID and password, their fingerprints and deployment pin. Three rows each, same two config fields and file mode 0600. |
| 2 | 01-2 expand contract (1) | ≠/≠ | Generated cluster ID changes password and its references. Five rows, both migration effects once. |
| 3 | 01-5 deploy requests (1) | =/= | No remaining divergence. Five creates, no effect; independent allocations can exchange IDs. |
| 4 | 04-1 atomic static deploy (2) | ≠/≠ | Build/bucket allocation order changes build hash, sync source and purge trigger. Both effects once. |
| 5 | 04-3 preview deploys (2) | ≠/≠ | IDs flow to URL, DB and build outputs. Same nine changes, one effect, 12 final rows. |
| 6 | 04-5 canary (1) | ≠/≠ | ID-derived hashes and generated password. Same ten rows, three effects. |
| 7 | 05-1 PR previews (4) | ≠/≠ | Function URL ID changes. Four writes to the new preview, 14 total rows, no effect. |
| 8 | 05-2 promotion (1) | ≠/≠ | Build ID flows to artifact URI and hash. Both effects once. |
| 9 | 05-3 cross-stack core (1) | =/≠ | Varies with allocation order; four writes, four rows. |
| 10 | 05-3 cross-stack core (5) | =/= | Seven changes, no effect. Also observed subnet ID swaps propagated to the DB in a partial run. |
| 11 | 05-4 multi-account (2) | ≠/≠ | Member account IDs change target paths, role ARNs and instance hashes. Each target resolves to the correct member in its own run. |
| 12 | 06-5 KMS (1) | ≠/≠ | Grant ID changes generated token and its fingerprint; five rows. |
| 13 | 09-1 Stripe (1) | ≠/≠ | Which price is throttled and the allocated price/secret IDs vary; five writes, no duplicate price. |
| 14 | 09-4 SSO (2) | ≠/≠ | Generated client ID/secret and derived fingerprint; seven writes. |
| 15 | 10-1 drift (1) | ≠/= | ID order affects VPC/route references. Five writes; no drift introduced. |
| 16 | 10-3 scale (3) | ≠/≠ | **Actual duplicate in run 2 on both hosts.** One purge in run 1, two in run 2; log ends `effect, effect, create` and a `fake.Throttled` retry on purge. Both end at 299 rows, subsequent apply empty. |
| 17 | 02-3 CodeDeploy (1) | ≠/≠ | Generated build/target IDs. One intent at kill, 13 rows after recovery, one build. |
| 18 | 04-5 canary (5) | =/= | One new migration in the tested release; the other log entry predates the fixture boundary. No replay of the migration. |
| 19 | 05-1 PR previews (3) | ≠/≠ | **Durable schedule difference.** Rust's budget put landed before the kill; in run 1 it issued one extra update on recovery (higher cloud version), in run 2 its row was already saved and serial differed. Both finish with 14 rows and no pending intent. |
| 20 | 07-4 restore (1) | ≠/≠ | Alarm/verification IDs swapped. Four final rows, one verification effect, no pending restore. |
| 21 | 09-2 GitHub (1) | ≠/≠ | Child IDs allocated in different order. Five final rows, no repeated create. |
| 22 | 09-6 Slack (2) | =/= | One probe and one notification. Kill before send, one pending intent; recovery clears it. The earlier timeout did not recur on Apollo. |
| 23 | 10-2 resume (2) | ≠/≠ | **Different crash frontier.** Both report their own three interrupted rows (refresh exit 3). Rust re-puts the DB once, Blood does not. Both then exit 1 as specified: 11 live, only jobs pending for insufficient capacity, one edge purge. |
| 24 | 10-3 scale (2) | ≠/≠ | **Durable schedule difference.** 171 vs 166 rows at kill, 11 pending each. Rust re-put five/four more objects than Blood; versions differ. Both finish at serial 613 with 299 rows, no intents and one purge. Recovery base 333 vs 323, so plan hashes differ. |
| 25 | 10-5 destroy (5) | ≠/≠ | **Serial difference.** 11 deletes each, same sole nonempty bucket and expected exit 1. Rust final serial 60/57 vs Blood 56/56. Different intent counts at kill; no missing delete. |

No Blood-only missing or duplicate effect was found. #19, #23, #24 and #25 are the first cases to
inspect after changing checkpoint grouping. Serial equality alone is not a correctness condition.
In #23 and #25 success would actually contradict the injected failure.

## Fixture failures

The previous `10-3 ... step 2: lock --json:` error discarded the subprocess error and exit
information. Its original cause cannot be recovered from that message. The harness now reports spawn
errors, limits subprocess output to 16 MiB, uses a bounded five-minute wall timeout and releases
recorded tapes and matching snapshots between cases. `--real` no longer records Rust tapes. The setup
and the targeted tape comparison passed on Apollo. Partial runs on memory-pressured romulus hit
wall timeouts in different commands, and a VM timeout and a slice limit in 10-3 before the intended
kill. Those runs were excluded, not counted as recovery mismatches.
