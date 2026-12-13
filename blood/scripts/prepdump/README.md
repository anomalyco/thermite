# Source preparation fixture

`blood/thermite/testdata/prepare-golden.json` is a frozen reference, not a build
output. Keep it independent of the code under test. From `blood/`, run
`blood test -k "prepare, its sites and erase_types"` and inspect
`out/prepare-diff.txt`. The test skips repository files whose SHA-256 no longer
matches `input`. Add new behavior tests directly to `thermite/source_tests.blood`.

For an intentional refresh, use an independent reference dumper (the original
tool and its build notes are archived at `b0138cf6:blood/scripts/prepdump`).
From the repository root, with `PREPDUMP` pointing to that executable:

```sh
data=blood/thermite/testdata
"$PREPDUMP" "$PWD" "$data/prepare-inline.json" > "$data/prepare-golden.new" &&
  mv "$data/prepare-golden.new" "$data/prepare-golden.json"
```

Review the diff and rerun the test. The dump covers `.js` and `.ts` files under
`examples`, `scenarios` and `plugins`, plus the inline cases. Each entry records
prepared code as line edits and a digest, imports, exports, plugin sources,
output paths, diagnostics, decision sites and type erasure results.
