# Real driver concurrency

From the repository root, with Node 22+ and built binaries:

```sh
node blood/concurrency/test.mjs target/debug/thermite
node blood/concurrency/test.mjs blood/out/thermite
node --test-name-pattern=lease blood/concurrency/test.mjs blood/out/thermite
```

Each case makes a fresh project in `blood/out/tmp`, runs the CLI without a tape,
and serves the probe plugin's API on an ephemeral loopback port. The fake holds
writes until the test answers them. `PROBE_TIMEOUT_MS` (default 5000) bounds a
stuck barrier; finishing quickly or printing two start events never proves overlap.

- Keep both independent creates open. Answer `a` and require `c` to receive its
  output while `b` is still outstanding. Check every row and count every write.
- Apply a chain twice and destroy it in reverse dependency order.
- Refuse `a` once. Check the failed/applied/blocked partition, retry, and check
  that `b` wasn't repeated. The declared error tag is checked last so a runtime
  error translating the exception doesn't skip the scheduling checks.
- While a create is unanswered, challenge its lock, watch the state directory
  for the same holder extending expiry by more than a full lease, and challenge
  again. Even if renewal stalls, try the contender and report duplicate requests.
- Commit remotely, kill the CLI before replying, then set only the dead holder's
  lock expiry to zero. The retry must read back the committed ID without another
  POST. This tests recovery, not an exactly-once guarantee for arbitrary plugins.

## Plugin test isolation

Run `node blood/concurrency/plugin-test.mjs blood/out/thermite` against the Blood host.
Two independent requests name an actual loopback listener. With the fake as a proxy both
must succeed without reaching the listener; with no proxy both must stay inside the fake
boundary and the case must fail. The checks cover normal and quick modes. Two more checks
hold a local driver call open while sending SIGINT or SIGTERM, then verify the worker's
exit code and cleanup under TMPDIR.
