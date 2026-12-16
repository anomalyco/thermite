# Thermite's Blood host

[Thermite is a library](LIBRARY.md). The CLI, engine and embedded PsychoScript runtime
are Blood packages in [workspace.blood](workspace.blood). Infrastructure programs
and plugins are JavaScript. Running them needs neither a compiler nor Node.

## Module map

All paths below are relative to [thermite/](thermite/).

| Area | Start here |
|---|---|
| Library handles and diagnostics | `api.blood`, `config.blood`, `diag.blood` |
| Terminal application | [../tmcli/](tmcli/) |
| Project root, stages, imports and TypeScript | `project.blood`, `stage.blood`, `source.blood`, `js_*.blood`, `typescript.blood` |
| Plugin packs, pinning and scaffolding | `plugin*.blood`, `fetch.blood`, `archive.blood`, `scaffold*.blood` |
| Program passes, values and decisions | `eval*.blood`, `labels*.blood`, `crossing.blood` |
| Dependencies and saved plans | `model.blood`, `plan*.blood`, `resource.blood`, `recipes.blood` |
| Scheduling and recovery | `apply_drive.blood`, `apply_workers.blood`, `apply_change.blood`, `apply_run.blood`, `crash.blood` |
| State, leases and secrets | `store*.blood`, `vault.blood`, `handles.blood` |
| Plugin calls, tests and fake API | `driver.blood`, `plugintest*.blood` |

## JavaScript execution

[The runtime package](runtime/) connects the engine to the vendored VM.
`rt.run` receives a script and run specification. A per-run `rt.Host` layer
answers calls, decisions, derivations, namespace resolution and module lookups.
`rt.Secrets` seals incoming values and resolves handles for supported operations.

The command shares a compiled-code store across workers. Drivers run through
`ps.run_direct_cached` with the standard library. Programs, pure planning hooks and
fakes use `ps.run_pure_cached`. Reusing compiled code does not share globals
or mutable JavaScript objects. Pure planning hooks can also reuse a successful
result for the same plugin hash and ordered input.

## Apply and recovery

The coordinator persists intents for ready changes before dispatch. Workers run
independent calls concurrently. The coordinator checkpoints completed results
before exposing them to dependents. A separate task renews the lease even if a
command blocks. Plugin tests with in-process fakes use inline dispatch so the
fake state and injected failures stay together.

A serial counts published snapshots, not resources. A retry can observe a write
that succeeded remotely before the response was saved. Exactly-once delivery
requires support from the receiving service.

See [CONTRIBUTING.md](CONTRIBUTING.md) for checks, [PARITY.md](PARITY.md) for
historical comparisons, and [CONTRIBUTING.md](CONTRIBUTING.md) for toolchain
findings.
