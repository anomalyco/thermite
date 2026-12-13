# Design docs

**Blood is the only thermite host (D48).** The CLI and engine live in `blood/thermite/`; `blood/runtime/` connects them to psychoscript. Programs and plugins remain JavaScript. From the repository root:

```sh
./scripts/build.sh      # produces blood/out/thermite
./scripts/check.sh      # repository checks
./scripts/scenarios.sh  # run the scenarios
```

## Reading order

1. [`v3/design.md`](v3/design.md): **the current design.** It folds in every decision made since v2 (D1–D49 and the plugin-runtime decisions, listed in its Appendix A) and lists what is still open.
2. [`v3/api.md`](v3/api.md): the API reference: `thermite.*`, plugin conventions, the CLI, the plan JSON, the error catalog, the plugin package format, the standard library a plugin's driver gets, and example programs. It marks what is decided, proposed and open. [`../reference.md`](../reference.md) is the part of it a program's author needs, on one page, without the status notes: what an agent's prompt includes.
3. [Scenario results](../../scenarios/RESULTS.md): what the scenarios exercise and where the design draws the line.
4. [State storage](v3/state-storage.md): checkpoint design and measurements.
