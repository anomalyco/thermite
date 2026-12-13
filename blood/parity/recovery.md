# Recovery audit for scenarios 10-2, 10-3 and 10-5

Run from the repository root. This prepares the three fixtures with Blood, kills the host
at each scenario's crash point, runs recovery and audits the snapshots against the contracts below.

```sh
node blood/parity/parity.mjs --recovery --blood blood/out/thermite
```

Add `--keep` and use the printed `scratch:` directory to repeat the file-only audit:
`node blood/parity/recovery.mjs "$scratch" blood`. The optional historical comparison
in [real-25.md](real-25.md) also retains a `rust` side when run with `--keep`.
The audit emits one JSON line per case and exits nonzero on a failed check.
Compare each host to its own fixture and kill snapshot.
The schedule, read counts and amount of work in flight can differ.

A retry must be a create followed by one update of the same physical resource,
with a matching pending create and identical inputs. If the object was already
visible at kill, only its version may change. `inFlight` lists retries where
the first PUT was not yet visible: the final document and intent agree, but the
snapshots cannot prove what the first PUT contained. A second effect or delete
is not a retry. The audit checks the expected failed resources in 10-2 and 10-5,
and convergence, a no-op apply and an empty plan in 10-3.

## Historical capture: pre-670c6e8b

Local fake runs at `ff4333f4`, Blood binary `09771f9d7b6a`, Rust `9e426407e7fc`.
Counts exclude setup. Reads are per command, beginning with the killed one.

| Case | Blood | Rust |
|---|---|---|
| 10-2 | 2 replayed PUTs, one purge; reads 11/0/6 | 3 replayed PUTs, one purge; reads 11/0/7 |
| 10-3 | 14 replayed PUTs, one purge; reads 198/170/2/2 | 7 replayed PUTs, **two purges**; reads 202/166/2/2 |
| 10-5 | 11 distinct deletes; reads 7/8 | 11 distinct deletes; reads 11/6 |

Blood's 16 repeated PUTs all followed reads of live version-1 objects and
changed only the version to 2. Both hosts ended with 11 live resources and
only jobs pending in 10-2, 299 settled rows and `subnets: 96` in 10-3, and only
the nonempty bucket in 10-5. The 10-5 database update was part of setup.

The offline probe passed Blood and flagged Rust's 10-3 purge. Both deliveries
were after restart, with a throttled resource PUT between them. The shared fake's
receipt fix landed in `670c6e8b` and was separately verified on both hosts.
These numbers describe the old fixture, not a failure of the fix.

## After the receipt fix

With the fixture from `670c6e8b`, both release binaries passed all three cases.
Both recorded one purge each in 10-2 and 10-3 and 11 distinct deletes in 10-5.
In 10-3, Blood retried nine writes and Rust five. Both converged on the same
299 resources and a subsequent apply made no changes. Retry counts depend on
which requests were in flight when the command stopped.
