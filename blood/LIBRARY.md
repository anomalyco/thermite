# Embedding Thermite in Blood

`thermite` is a library. `tmcli` is one application using it. The independent
[embedding package](embedding/) exercises the API in process, including real
file creation and deletion. It has no dependency on `tmcli`.

## Wire the host once

Add the packages from `blood/pkg/*`, `blood/runtime` and `blood/thermite` to
your Blood workspace. Use the [pinned toolchain](CONTRIBUTING.md) and the
[consumer manifest](embedding/package.blood) for the dependency grants. You
can omit `tmcli`, `embedding`, and the CLI assets from the consuming workspace.
The shipped plugins and reference are already embedded in the library.

```blood
provide { std.sys.Host, thermite.Native, thermite.JournalMemory } {
    provide { std.sys.ProcSys, rt.Https, rt.CommandBackend, ps.CodeStoreMem, thermite.QuietEvents } {
        let stack = thermite.open("./infra")
        let dev = stack.stage("dev")
        let plan = dev.plan()?
        if plan.diagnostics.len() == 0 && !plan.idle() {
            let result = dev.apply(plan)?
            // Inspect result.verdict and result.json here.
        }
    }
}
```

This example assumes a locked project and an existing stage. The two `provide`
blocks select native filesystem, clock, network and process services, a journal
cache, and the JavaScript runtime. Keep them around related operations to reuse
compiled code. Replace `thermite.QuietEvents` with a layer implementing
`thermite.Events.event(e: jv.Json)` to receive progress synchronously. The host
owns display, approval, cancellation requests, exit status and error handling.

## Operations

`thermite.open(directory)` selects a stack directory, including a new one. No
project is loaded until an operation needs it. `stack.stage(name)` selects
a stage without creating it. Handles retain configuration, not a lock or a
cached copy of state. Each call opens the current project and stage.

| Receiver | Methods |
| --- | --- |
| Stack | `init(ts)`, `lock(update)`, `schema(optionalName)`, `rename(name)`, `set_backend(url)` |
| Stack | `create_stage(name)`, `stages()`, `remove_stage(name, force)` |
| Stack | `new_plugin(name, from, only)`, `test_plugin(path, options)`, `listen_fake(path)` |
| Stage | `plan()`, `apply(plan)`, `apply_id(optionalId)`, `destroy()` |
| Stage | `status()`, `inspect()`, `refresh(write)`, `abort()`, `set_secret(name, bytes)` |

- Catch `thermite.Diag` for operation errors. `code`, `at`, `message`, `fix`
  and `extra` are structured fields. A returned plan can also carry diagnostics.
- A `thermite.Plan` has `id`, `complete`, `diagnostics` and `json`. A cut can
  produce an incomplete preview. `apply(plan)` uses the saved ID, never the
  caller's mutable JSON. Pass `.Some(id)` to `apply_id` to approve a saved plan
  across processes. `.None` makes a plan under the lease. Neither prompts.
- `apply` and `destroy` return a `Deployment` with a `Converged`, `Incomplete`
  or `Failed` verdict. Inspect `json` for applied, failed, blocked and next
  operations. A returned result alone does not mean convergence.
- `refresh(false)` checks live state. `refresh(true)` also records successful
  reads. The verdict is `Clean`, `Drift`, `Interrupted` or `Failed`.
- `status()` gives a summary; `inspect()` returns the stage state, including
  resource rows. `set_secret` accepts bytes directly. The caller owns its
  input buffer; the CLI's newline trimming is not part of the API.
- `test_plugin(path, thermite.TestOptions {})` runs in process. Live mode is
  opt-in. `listen_fake` returns a listener, fake code and endpoint metadata.
  Serve accepted connections with `thermite.fake_serve_one` and a shared
  `thermite.fake_held()` state, or call `thermite.fake_serve_forever`. The
  caller owns the listener and closes it.
- Other reports are `jv.Json` values. The reference and build information
  are `thermite.REFERENCE`, `thermite.VERSION` and `thermite.BUILD_CHANNEL`.
