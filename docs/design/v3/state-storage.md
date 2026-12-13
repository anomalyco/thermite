# State storage: one logical checkpoint, two publication mechanisms

Research note, 2026-12-12. The baseline is `33ad352b`. The journal code in the
integration checkout is an experiment, not an established file format. Numbers
below distinguish CLI traffic, replayed traces, and simulations.

## Recommendation

**Address large values first, then journal the much smaller metadata.** Share
one logical checkpoint format between local and S3. Use a bounded coalesced
patch over a snapshot rather than a separate object per operation. Avoid a
resource-per-object layout. The exact thresholds below are experimental.

```text
stage head             identity, serial, lease, abort, revision, consumers
                       snapshot digest, sealed ranges, active range
snapshot               packed state as of one serial
range                  base serial, changed rows, deleted keys, metadata edits
blob                   SHA-256 → immutable encoded string or large field
saved plan             same blob namespace, never a second copy of the code
```

1. A small local stage can keep its existing standalone JSON snapshot.
   Promote when the file crosses 64 KiB. Remote state keeps the conditional
   head at the original key. Accept prior full snapshots; the first successful
   conditional mutation upgrades them. Old readers must reject a new head
   rather than silently decode it as an empty stage.
2. Separate strings ≥64 KiB and bulky aggregate fields before diffing. The
   threshold applies to encoded bytes. One immutable object can serve two
   resource rows, their pending replacements and a saved plan within the
   same scope. Keep secret material sealed. Validate digest, type, and
   generation on read. Treat local caches as disposable.
3. Compute the active patch **against the last sealed baseline**, not against
   the last mutable head. Keeping only the latest row is sufficient even
   across many checkpoints. Insert followed by delete cancels if the row
   wasn't in the baseline. An older baseline row requires a tombstone.
   A snapshot of the current state includes unresolved operations.
4. Publish up to 16 KiB of patch in the root. On overflow, publish the
   coalesced range immutably, then conditionally switch the root. Fold to a
   snapshot when a range exceeds 128 KiB or an eighth segment would be
   needed. The core cold read is one root, one snapshot and 0–7 segments;
   blobs and cross-stack discovery are additional. The active cap is not a
   cap on the entire head: the consumer map also needs a size budget.
5. Cache only verified immutable content. A fresh command revalidates
   cached large values against the remote ETag. Always refresh mutable
   consumer discovery; reuse a parsed sibling projection within the command
   only on an exact strong validator match from a new listing.
6. Optimize for request count as well as bytes. First remove redundant
   read-before-write checks that the atomic publication already performs.
   Next, avoid materializing untouched inputs, track dirty keys directly,
   and fetch independent segments concurrently. Measure before adding
   compressed pages or a tree. A 16 KiB patch is a tuning choice, not a
   requirement for correctness.

This is specifically a design for an authoritative, strongly consistent
store with conditional replacement and an opaque validator for the exact
current bytes. The logical format can be ported to other object stores,
but signing, key custody, conditional semantics, and per-key write rates
must be qualified separately. In particular, R2's documented same-key
write limit makes hot-head throughput a deployment constraint.

## What has to survive

An apply commits **intent before dispatch**, then **result before releasing
dependents or reporting durable success**. Group ready intents together and
group completed results together, never move a call across a barrier. A
checkpoint is a state transition, not an audit event that has to be replayed
forever. A crash after the provider took an action, but before the result
committed, must leave the intent and its original create nonce recoverable.
Only the provider can deduplicate an effect or tell us what happened. A state
lock alone cannot make an external call exactly once.

A reader that pins one valid root must see that exact state, or fail with a
located error. Don't mix two roots, guess which orphan is latest, treat a 403
as an empty state, or skip a missing record. The logical serial binds plans;
lease renewal, storage layout changes and compaction must not advance it. A
new incarnation of the same stage name is a different history.

## What actually costs money and time

Two file resources used the same inline 512 KiB JavaScript module. A third
file changed a single byte. This exercises the same string-valued input
path as a Worker, without requiring Cloudflare. The CLI ran against a
SigV4-verifying loopback object store, not a live WAN. Totals below count
S3 request and response **body** bytes, excluding headers and KMS.

The baseline uploaded 5,252,787 bytes and downloaded 18,907,391 on that one
change, with 18 GETs and five PUTs of the stage itself. Even a no-op apply
uploaded 2,101,367 bytes. The problem is not just the final save. Lease
checks, consumer discovery, renewals and plan persistence also touch state.

### Measurements on the running CLI

Measured S3 body bytes in a warm checkout, except the cold status row.
Each program wrote the two files and a revision file. Plans and applies
ran as separate CLI processes. The initial CLI spent one large upload on
each full checkpoint. The final prototype uploaded the code once while
saving the first plan, then reused it in the apply and both rows.

| Operation | Original sent + received | Prototype sent + received | S3 requests, old → new |
| --- | ---: | ---: | ---: |
| One-byte change | 5,252,787 + 18,907,391 | 11,191 + 25,479 | 28 → 24 |
| No-op apply | 2,101,367 + 10,504,287 | 4,745 + 15,216 | 17 → 16 |
| Fresh checkout status | 0 + 4,201,432 | 0 + 528,748 | 5 → 5 |

The one-byte edit transferred **36,670 bytes instead of 24,160,178**
(99.85% less). The first, side-object-per-save prototype transferred
only 22,695 bytes but needed 36 requests. With a synthetic 20 ms delay per
service request, it lost to the original on that edit (815 vs 682 ms in
one pair). The final coalesced version beat the original (609 vs 750 ms
in a separate series, three alternating pairs). The equivalent local edit
took 80 vs 103 ms, and the local working set on disk excluding plugin packs
was 534,281 vs 3,153,725 bytes. These short timing runs shared CPUs with
tests. Treat them as indicative; the byte and request counts are the
stronger evidence.

**Limitations observed:** cold status still materializes input code even
when it is not an output. In the delayed series it took 228 vs 207 ms
despite downloading fewer bytes. In an unchanged output-only stack with
100 sibling stages, repeated consumer scans went from 200 to 100 sibling
GETs (216 → 114 total S3 requests), still linear. These are separate read
problems, not reasons to defer writes. The prototype still serializes the
logical state to compute changes; a smaller transfer is not an incremental
CPU algorithm. Current local object publication also incurs extra flushes
when new objects are created. No live AWS, R2 or MinIO service was used.

Reproduce the wire experiment with a built CLI and the same fixture checkout:

```sh
THERMITE_BIN=/absolute/path/to/thermite node blood/bench/storage.mjs
BENCH_DELAY=20 BENCH_UPDATES=1 THERMITE_BIN=/absolute/path/to/thermite node blood/bench/storage.mjs
```

`BENCH_DELAY` adds latency to the loopback service, not bandwidth limits
or real TLS. `BENCH_BYTES`, `BENCH_SIBLINGS` and `BENCH_UPDATES` vary the
payload length, other stages and update count. The fixture generates local
files only. Compare both binaries with the same flags. Never use an
already-populated bucket as a performance fixture.

## Terraform, Pulumi and Thermite

Separate *when* a checkpoint must commit from *what* it writes.

| Backend | Unit of persistence and timing |
| --- | --- |
| Terraform local | The [filesystem state manager](https://github.com/hashicorp/terraform/blob/ff79b3b490ca06ec4acc0003212f46a0e89c9008/internal/states/statemgr/filesystem.go#L130-L248) writes the state file in `WriteState`, rather than waiting for `PersistState`. |
| Terraform CLI with S3 | The [apply hook](https://github.com/hashicorp/terraform/blob/ff79b3b490ca06ec4acc0003212f46a0e89c9008/internal/backend/local/hook_state.go#L43-L72) updates working state and checks whether to persist. The [default minimum interval](https://developer.hashicorp.com/terraform/cli/config/environment-variables#tf_state_persist_interval) is 20 seconds, not a timer guaranteeing a save every 20 seconds. [Final persistence](https://github.com/hashicorp/terraform/blob/ff79b3b490ca06ec4acc0003212f46a0e89c9008/internal/backend/local/backend_apply.go#L500) also runs. Changed snapshots are [serialized as a full file](https://github.com/hashicorp/terraform/blob/ff79b3b490ca06ec4acc0003212f46a0e89c9008/internal/states/remote/state.go#L169-L215) and [uploaded as one object](https://github.com/hashicorp/terraform/blob/ff79b3b490ca06ec4acc0003212f46a0e89c9008/internal/backend/remote-state/s3/client.go#L195-L213). Locking and bucket versioning protect different things; neither captures a change not yet uploaded. |
| Pulumi DIY, filesystem or S3 | [Snapshot persistence](https://github.com/pulumi/pulumi/blob/27859e6388b32b047db1e40cb24fb1bdc2b9e14f/pkg/backend/diy/state.go#L256-L405) writes the whole checkpoint when saved. [Skipping intermediate saves](https://github.com/pulumi/pulumi/blob/27859e6388b32b047db1e40cb24fb1bdc2b9e14f/pkg/backend/snapshot.go#L1058-L1105) changes the recovery window. |
| Pulumi Cloud | [Operation journaling](https://www.pulumi.com/blog/journaling-ga/) is the default with CLI 3.225.0+ and supporting service. [Batched operation entries](https://github.com/pulumi/pulumi/blob/27859e6388b32b047db1e40cb24fb1bdc2b9e14f/pkg/backend/httpstate/journal/snapshot.go#L166-L277) go to the service. Older snapshot-delta transport still serialized whole checkpoints client-side. |
| Thermite | The CLI publishes a durable group of intents, then durable results. It stores large values separately, folds repeated updates into a bounded patch, and reconstructs the latest state itself. No state server or remote append operation is required. |

This is a protocol comparison, not a speed comparison against either tool.
Neither the CLI nor the state service can atomically commit a provider's API
response together with state. The important distinction is whether recovery
has a durable record of **what was attempted** before the process died.

## Alternatives

1. **Compress the whole file.** Good for repeated names and fields. It
   still scales with the entire stage, and a single already-compressed or
   high-entropy field defeats it. Compression is a codec, not a commit protocol.
2. **One immutable delta per barrier and one mutable manifest.** Easy to
   audit. It adds a second serial PUT to the critical path and up to 32 GETs
   to recover the current snapshot with our experimental bound. It also
   accumulates unreachable history. A count bound does not bound byte size.
3. **A bounded coalesced set of changes in the root.** Keep the latest
   after-image or tombstone for each changed key relative to a base. A
   result can replace its earlier intent in the *next* atomic root; it
   cannot overwrite the only durable intent in place before succeeding.
   Keep the tail small by bytes. This removes the additional log PUT and
   long serial replay for ordinary writes. Every lease mutation repeats
   this bounded tail, so separate large values before choosing the layout.
4. **A shallow persistent tree.** Reuse immutable pages, with a small root
   directory. It wins when a large, incompressible base changes sparsely.
   It loses badly for small stages and full scans with many tiny pages.
   Prefer adaptive byte-sized partitions over one object per resource.
5. **Permanent monotonically numbered create-only slots.** All contenders
   for the next transition must select the same key. This avoids a hot
   overwrite key on stores with strict per-key limits. It moves cost into
   tip discovery, uninterrupted retention of slot keys, and safe generation
   retirement. Never delete old slots and then assume absence proves a slot
   was never committed. Don't mix this with an independently authoritative
   mutable pointer.

### Trace replay and cost model

In a second experiment, two 128 KiB copies and 12 small edits generated 67
actual stage publications, including lock changes. Re-encoding those writes
without changing their boundaries gave these metadata costs. The immutable
payload shared by the packed variants, initial genesis, saved plans and
unchanged network reads are outside this comparison. These are **modeled
encodings** of real writes; the implementations have different envelopes.

| Layout | Body bytes written | PUTs | Mean cold object reads before payloads |
| --- | ---: | ---: | ---: |
| Full JSON | 17,420,278 | 67 | 1 |
| Full packed JSON after separating large strings | 121,282 | 67 | 1 |
| Snapshot plus individual delta objects | 107,224 | 106 | 15.48 |
| Snapshot plus inline coalesced changes | 131,326 | 67 | 2 |
| Packed state inline below 16 KiB, overlay above | 134,200 | 67 | 1 |

The key comparison: once the script is separate, spending 39 extra PUTs to
save ~14 KiB is a bad trade for this workload. Don't force a log on a tiny
stage just because the original JSON was huge.

A different simulation used 40 updates with separate intent and result
barriers, 80 writes total, zlib level 1, and 128, 2,048 and 16,384 rows.
At 2,048 repetitive rows the coalesced journal wrote 76 KiB vs 1,588 KiB
for compressed whole checkpoints. At 16,384 high-entropy rows a 64-shard
base with an overlay wrote 3,217 KiB vs 13,384 KiB for an unsharded base
with an overlay, but cost 65 cold GETs instead of two. These are modeled
bytes and request counts, not observed cloud latency. They support adaptive
layouts, not a universal threshold or fanout.

## The Worker example

- `plugins/cloudflare/lib/workers.js` accepts either a `code` asset or
  literal `content`. With `thermite.asset(...)` the program already names
  a path and hash. The driver loads build artifacts for upload. Don't make
  state an implicit source-code backup. Verify the asset against the plan
  before using it.
- With literal `content`, the provider may need the old value on adoption,
  replacement, refresh, recovery or destroy. A hash alone is not a durable
  copy. Store the encoded value once under its digest, referenced by plan,
  pending intent, committed row and backup. Put blobs in a project, stack
  and incarnation namespace. Do not deduplicate secrets across scopes.
- Keep references internal. A user object named `$blob` is data. Encode
  references in an unambiguous versioned representation. Hash deterministic
  uncompressed bytes; include the kind and codec in the reference contract.
  Encrypt sealed bytes before storage, never publish plaintext secret
  hashes. Verify length, digest, schema and expansion limits on read.
- Loading everything eagerly saves uploads but still makes new checkouts
  download code. Prefer reusing verified matching bytes from the program or
  build cache, and fetch only when an operation needs bytes. Keep exact values
  for pinned reads. Hooks that inspect arbitrary prior inputs need full
  materialization unless they declare narrower requirements. Never pass a
  digest instead of a string to an existing plugin.

## Publication and recovery checks

| Failure | Required result |
| --- | --- |
| Crash while staging objects | Old root remains authoritative; orphan is not a commit. |
| Intent publication fails | Do not dispatch. |
| Provider accepts a create, reply lost | Recover via pending intent and nonce; observe before retry. |
| Head PUT succeeds, acknowledgement lost | Re-read and identify the commit or leave the result uncertain. No unconditional retry. |
| Renewal races with save | Rebase only lease metadata after proving owner, incarnation, serial and exact predecessor still match. Preserve abort. |
| Another writer takes over | A stale writer cannot publish even before the new owner changes data. |
| Compaction fails or loses the race | Previous root still resolves. Compaction is optional for acknowledgement. |
| Missing object or invalid digest | Fail closed. A warm cache must not fabricate a committed remote object. |
| Reader holds old head during compaction | Keep every reachable object for that reader and backup. |
| Stage removed and recreated | New generation, key, history and plan namespace. An old writer cannot attach to it. |

A bounded state-space exploration examined 3,076 states / 8,075 transitions
for exact-predecessor publication and 119 states / 246 transitions for
pinned compaction. Fourteen intentionally weakened variants produced
counterexamples. For example: writer A reads, commits another operation,
refreshes only the ETag, then publishes its stale state. Or a collector
deletes a staged object before its writer publishes. This checks a model,
not the Blood code or provider behavior outside those bounds.

**S3:** persist immutable data first, then conditionally replace one root
using the validator paired with the exact bytes read. Include unique
revision bytes even on a lock-only transition. Strong reads, atomic
preconditions and non-reused validators for distinct revisions are
assumptions, not properties implied by an S3-shaped API. Do not infer
success from a 412 or failure from a timeout. Direct AWS S3 and R2 have
different same-key limits. A test against an S3 fake does not certify
an endpoint or provide KMS on that endpoint.

**Local:** keep the existing stable directory guard, serial check, private
mode and exact `.bak`. Flush new content before making a root point to it.
A same-directory pack can share the backup directory flush: flush new pack,
new head and backup files, install backup, sync directory, install head,
sync directory. A pack in a different directory needs its own durable
directory entry. Never skip an ordered barrier to win a benchmark. Back up
the reachable graph and key material, not the small head alone.

**Reclamation:** bound replay separately from retained bytes. Plans, prior
heads, current readers, in-progress uploads, `.bak` and versioned restores
can all retain objects. Do not expire content by age. Until there is a
fenced collection protocol, reclaim only with writers and readers quiesced
and a verified root set; a separate offline copy into a new namespace is
safer than a concurrent delete sweep. Never restore an old root in place
under active writers.

## Sources

- [Pulumi Cloud operation journaling](https://www.pulumi.com/blog/journaling-ga/),
  [Cloud snapshot fallback](https://github.com/pulumi/pulumi/blob/27859e6388b32b047db1e40cb24fb1bdc2b9e14f/pkg/backend/httpstate/snapshot.go#L37-L125)
  and [DIY snapshot persistence](https://github.com/pulumi/pulumi/blob/27859e6388b32b047db1e40cb24fb1bdc2b9e14f/pkg/backend/diy/snapshot.go#L34-L37).
  Cloud has a coordinating service; a DIY object store does not.
- [AWS S3 consistency](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html#ConsistencyModel),
  [conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html),
  [ETags](https://docs.aws.amazon.com/AmazonS3/latest/API/API_Object.html)
  and [versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html).
- [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/),
  [R2 limits](https://developers.cloudflare.com/r2/platform/limits/),
  [MinIO consistency qualifications](https://github.com/minio/minio/blob/master/docs/distributed/README.md#consistency-guarantees).
- [Git objects](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects),
  [IPLD HAMT](https://ipld.io/specs/advanced-data-layouts/hamt/spec/),
  [Iceberg manifests](https://iceberg.apache.org/spec/),
  [Dolt chunking](https://www.dolthub.com/blog/2022-06-27-prolly-chunker/).
- [SQLite atomic commit](https://www.sqlite.org/atomiccommit.html),
  [Linux fsync](https://man7.org/linux/man-pages/man2/fsync.2.html)
  and [rename](https://man7.org/linux/man-pages/man2/rename.2.html).
