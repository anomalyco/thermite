# The executable model

> **Historical.** This is the record of the retired Rust engine. Paths, tests, version numbers and implementation limits below refer to that engine. Its findings informed the [current design](design.md); D48 replaces the host. For the Blood build and checks see the [design index](../README.md).

D19 asked for the executable model next: an engine on psychoscript with a fake plugin, and the 58 scenarios of the v2 stress test rewritten as real programs. It was built to find out whether the v3 design holds when programs run. The decisions its runs led to (D23–D31 and the plugin-runtime decisions) have since been built into it, and it is now the v1 engine: it runs real programs on the plugins the binary ships, and it still runs every scenario.

- What the runs found: [`scenarios/RESULTS.md`](../../../scenarios/RESULTS.md).
- This doc: what is built, how pending values, provenance and secret handles work on psychoscript's labels and what labels can't do yet, what is left out, what the first plugin for a real cloud found, what a second plugin and the commands that make and test one found, what the first real use found: DNS, Cloudflare and bare metal from one program, and what moving the standard library into psychoscript found.

Nothing here is a decision. Where the engine had to pick an answer to an open item, RESULTS.md lists the pick.

Sections 1 to 5 describe the engine as it is. Section 6 lists where it differs from the design, section 7 what building the Cloudflare plugin found, section 8 what the GitHub plugin and the plugin commands found, section 9 what the first real use found, section 10 what moving the standard library into psychoscript found, and section 11 what the decisions that closed the design gaps and the API benchmark's proposals changed.

## 1. What is built

| Path | What it is |
|---|---|
| `crates/thermite` | The CLI: `init [--ts]`, `plugin new`, `plugin test`, `plugin fake`, `lock [--update]`, `plan`, `apply [--plan <id>]`, `destroy`, `refresh [--check] [--write]`, `status`, `schema [<name>]`, `rename <name>`, `backend set <backend>`, `abort`, `secret set <name>`. Every command takes `--json`, and the ones that work on a stage take `--stage` |
| `crates/thermite-engine` | The engine. `labels/` is what crosses into a program's VM and back, with its labels, and `eval/decide.rs` answers the VM's hook. `source.rs` prepares a program file: what can be known without running it, and its `import` and `export`. `eval/` runs one pass of a program. `plan.rs` and `resource.rs` turn a pass into a plan. `apply/` is apply and destroy, and `refresh.rs` is refresh. `project.rs` is `thermite.lock` and the commands that write it, and `schema.rs` prints a plugin's types. `store.rs` is the local backend. `plugin.rs` and `driver.rs` load and run plugins, and `builtin.rs` carries the ones the binary ships. `secrets.rs` holds secret bytes |
| `psychoscript-std`, a dependency | The standard library a plugin's driver gets (`design.md`, section 5.11). It began here as `crates/thermite-std` and is psychoscript's crate now, pinned in `Cargo.toml` (section 10) |
| `crates/thermite-scenarios` | The scenario runner, and the fake cloud it serves on a local port (`fake.rs`) |
| `plugins/` | The plugins that ship with the binary: `command`, `http`, `build`, `random` and `file`. And three that don't: `cloudflare`, the first plugin for a real API, `github`, written by hand, and `latitude`, for Latitude.sh's bare metal, each with tests in its own folder ([`plugins/README.md`](../../../plugins/README.md)) |
| `examples/` | Programs that run as they are: on the shipped plugins, one that deploys an app to Cloudflare, and one that deploys a server to Latitude.sh and points a Cloudflare zone's names at it ([`examples/README.md`](../../../examples/README.md)) |
| `scripts/cloudflare/` | The generator of the Cloudflare plugin's data, and the script that runs its example, its cases and an adoption against the real API |
| `scripts/github/` | The script that runs the GitHub plugin's tests against GitHub itself |
| `scripts/latitude/` | The script that runs the Latitude.sh plugin's free cases against Latitude.sh itself, and the ones that cost money with `--costly`. Not run yet: it needs an API key |
| `scenarios/` | The 58 scenarios in ten tracks, four model checks in `00-model`, and the plugins they use: `plugins/fake` (about 140 types and reads) and `plugins/site` (components only) |

There are five kinds of test. The scenarios drive the real binary through plan, apply, a second apply that must change nothing, crashes and destroy, against the fake cloud. `crates/thermite/tests/cli.rs` drives the binary on the examples and pins down what each command does, with the shipped plugins and nothing off this machine, and the files beside it do the same for one area each: schemas, secrets and credentials, a replace's order, drift, fetching, `http` and `build`, `init`, TypeScript, the plugin commands. `crates/thermite/tests/cloudflare` drives it on the Cloudflare plugin, against a server in the test that answers as Cloudflare's API does. A plugin's own tests are in its folder, and `thermite plugin test` runs them against the plugin's fake: `crates/thermite/tests/github.rs` does that for the GitHub plugin, `tests/cloudflare` for the Cloudflare plugin and `tests/latitude.rs` for the Latitude.sh plugin, which it also drives against its fake served by `thermite plugin fake`. The rest are tests of one part: what a driver is given and what its errors mean (`crates/thermite-engine/tests/driver.rs`), and the pure functions beside their code. The standard library's own tests are with the library, in psychoscript's repository. `check.sh` runs all but the scenarios, which run on their own. Three scripts are run by hand: `scripts/cloudflare/live.sh` takes `examples/cloudflare` through its whole life against Cloudflare itself, and then the plugin's cases and an adoption. `scripts/github/live.sh` runs the GitHub plugin's cases, a round of drift and a rename against GitHub. `scripts/latitude/live.sh` is the same for Latitude.sh, and waits for an API key.

## 2. How a program runs

A program runs in one mode only (D1). A **pass** runs `thermite.js` from the top on a fresh VM with nothing to call but the host. The VM is in plan mode (`planmode.rs`): it has no standard library, no clock and no random numbers, so a pass gives what the pass before it gave.

- A resource call records a declaration and returns a record at once. An output that isn't known is a pending value.
- A read answers from the results this command already has. One it doesn't have yet returns a placeholder and is put on a list. When the pass ends, the engine fetches the list in one batch and runs the pass again, until a pass asks for nothing new. A caller sees one pass (D2).
- A control-flow decision on a pending value ends the pass with a **cut**.

**Plan** is one pass compared with state. For a cut at a boolean decision it runs the pass again with each answer assumed and shows the result as a preview, for up to four previews (D3).

**Apply** is a loop over passes. It dispatches every approved change whose inputs are known, up to sixteen at once. When calls land it runs the pass again: what was pending is now a value, so declarations that waited become ready and a cut resolves because this pass knows more. What a later pass shows beyond the approved plan has to equal an approved preview. If it does, the apply goes on. If not, what the approved plan showed still runs, whichever call lands first, and then the apply stops as `incomplete` and names the plan to approve next. Deletes run last, in reverse dependency order.

**State** is one JSON file per stack and stage: rows, a serial, outputs and pinned targets. Every write keeps the version before it beside the file as a `.bak` (D26). Every plugin call is bracketed by two writes: the intent before it, with the physical name the resource will get, and the row after it. A run that dies in between leaves a row that says what was in flight. Running the same command again finds the resource by that name and goes on (D18). An effect that was in flight runs again: nobody knows whether it ran, and an effect has to be safe to run twice (D28).

**Destroy** works from state alone and runs no program.

**Refresh** reads every row through its plugin's `read` and compares what the row declares with what is live (D23). It reports by default, and writes state only when told to.

## 3. Labels: pending values, provenance and secrets

The design wants a pending value to be a label on a VM value, with a hook at control flow (`design.md`, section 15.2). psychoscript has both behind its `labels` feature, and since 0.7.0 a second hook, on derivations. The host labels the values it hands a program, the VM keeps the labels on everything the program computes from them and gives a host call its arguments with theirs. Before a labeled value decides control flow, the VM asks the host's hook, which lets the program go on, answers the decision or ends the run. Before an operation derives a value from one with a label the host picks, it asks the host too, which lets the result carry the labels, gives the result itself or ends the run there. psychoscript's `rust/LABELS.md` has what each operation does with a labeled value. The engine runs every program with labels on, on psychoscript 0.7.0: the program rewrite, the placeholder objects, the wrapped built-ins and the matching of known values that stood in for them ("phase 0") are gone.

### 3.1 The labels

| Label | On | What it says |
|---|---|---|
| `pending:<ref>` | An output, or a read's result, that is known after apply | It isn't known yet. A prop that holds it depends on its producer, and a decision on it is a cut |
| `from:<key>` | Every leaf of a known output of the resource `<key>` | Where it came from. A prop, a plugin instance's config or an option that holds it, however it was computed, depends on that resource (D31) |
| `secret:<id>` | A secret handle | Nothing may look at it (D11). Kept apart from pending |

A labeled value still needs a value in the VM: a placeholder of the type the schema declares (`crates/thermite-engine/src/labels/`). Text and a handle stand as placeholder text, a number as a number of its own, so small that arithmetic on it is plainly another number, a boolean as `true`, and a record, a list or a map as an object the prelude makes. `typeof` gives the declared type, and a placeholder is never null.

Text the program joins with `+`, a template, `join` or `concat` says where each labeled part is (psychoscript's labeled parts), and a string that crosses back to the host is cut at its parts into a `{ "$join": [...] }`, whatever the text between them holds. A pending part reads as placeholder text in the VM: U+E000, a kind, a number, a word and U+E001. The engine looks for placeholder text only in text that says nothing of its parts, which is what `JSON.stringify` writes: that is the one stopgap left. A handle's placeholder holds a backslash, which JSON.stringify doubles every time it writes the handle into a JSON string: the count says how many times the secret's bytes are escaped where they go in.

The `from:` labels are a known value's dependencies. A value that is known at plan orders what uses it in a plan, in an apply and in a destroy, without `dependsOn` (I11): 09-4's grant waits for the API whose scopes it takes. A logical ID that holds one is `E_ID_DERIVED`, as an ID built from a pending output is. A read's result carries none, so the loop that takes over a zone's records builds its IDs from them (section 9).

A record is a host-items object (psychoscript 0.5): a name that neither it nor `Object.prototype` has goes to the prelude, and the read is `E_NO_SUCH_ATTR` or `E_OUTPUT_MISSING` (D25, D30). psychoscript calls the record's `get` from the read's own place (0.7.0), so the error is at the line that reads, whether anything uses what it read or not. A name taken by destructuring is checked too.

### 3.2 What a pending value does

| The program does | What happens |
|---|---|
| Passes it as a prop, in an array, in an object, through a spread, in a template, `+` with text, `JSON.stringify` | It flows. The resource depends on its producer |
| Reads a field of a pending record, or a literal index or key of a pending list or map whose shape the type declares | It flows: the result is pending |
| Reads a name a record doesn't have | `E_NO_SUCH_ATTR` or `E_OUTPUT_MISSING` at the read |
| `if`, `?:`, `&&`, `\|\|`, a comparison, and `??`, `?.` or a default value on one that may be null | A **boolean cut**, with a preview of each answer: the hook answers the decision with each (`Verdict::Take`). One question of one value is one assumption (D34, section 11) |
| A branch on its type (`typeof x === "number"`), on null (`x !== null`), or on text with something around its parts | No cut. A question about the type or about null is answered where it is asked, from the declared type, and text with something around its parts is never empty. Only when no pending value in it is nullable or untyped |
| `typeof x`, or `x !== null`, as data | The declared type, the answer: plain values, without labels, on the same terms |
| A loop over it, a spread into an array, a callback built-in over it (`.map`, `.filter`), a loop test, a `switch`, a computed key, a `Map` or `Set` key, `.length` or a method of a pending list or map | A **plain cut**, where it is made |
| Arithmetic, a string method, `.length` of text, a built-in that computes from it (`Math.min`, `Object.keys`, `split`), a character taken from its text | A **plain cut** at the line that does it |
| A comparison it doesn't branch on | A boolean that carries the label. A branch on it later is a boolean cut. Passed to a resource, a read, a plugin or the stack's outputs, it is a **plain cut** at the call that gets it |
| Uses it as a logical ID | `E_ID_DERIVED` |
| Puts a `try`/`catch` around any of it | Nothing changes: a cut ends the run, and no `catch` or `finally` runs |

A secret handle flows through the same data positions when the prop accepts secrets, and through text around it. A branch or a loop on one is `E_SECRET_BRANCH`, and a comparison or anything else that computes from it (`.trim()`, `.slice(0, 7)`) is `E_SECRET_OP`, at its line. A question with one answer, whether a handle is null or text, is no error.

The checks in `scenarios/00-model` run a program for each row of these tables.

### 3.3 The hooks

The hook on decisions (`crates/thermite-engine/src/eval/decide.rs`) is told the kind of a decision, the labels of the value that decides it, and where it is: the line and the column at which the statement or the expression that decides starts. It is also told the value (`Decision::value`, text with where its labeled parts are) and, for a value a derivation made, the operation that made it and what that took (`Decision::origin`). Those say what the decision asks: about a type, about null, a comparison, or text with something around its parts, also when the comparison was made on one line and branched on later. The syntax at the decision's place (`eval/site.rs`, with the oxc parser) still says whether a branch is a loop's test or a switch, which no preview can answer, and what a decision asks of a value the program got as it is. A decision in the prelude is the engine's own and always goes on, and so does one on values that are only known.

The hook on derivations (`eval/derive.rs`) picks `pending:` and `secret:`, and is told the operation (an operator as written, `template`, `String`, a built-in by its name), what it took and gave, and where it is. Text around a value (a template, `+` with text, `String`) and `JSON.stringify` let the labels carry on. `typeof x` and a comparison with null are answered there, from the declared type, as values without labels. A question whose answer isn't known yet (a comparison, `!`, a method that answers true or false) carries the labels on to the branch that decides on it. Anything else is a plain cut at the operation, or `E_SECRET_OP` there for a handle. A read's result that isn't fetched yet waits for it, as a read does.

A cut either hook raises ends the run where it is (`Verdict::Abort`, `Derived::Abort`): no handler of the program takes it, so no `try` can swallow it, and `E_CUT_SWALLOWED` is gone. A stop a host call raises interrupts the run the same way.

### 3.4 What crosses back

Every value a host call gets crosses back with its labels (`labels::from_vm`). A placeholder is a `$pending` or `$secret` marker again, and text with labeled parts a `$join`. A value computed from a pending value or a handle mostly never gets there, as the hook on derivations stops it where it is made. What does, a boolean no branch decided, is told by a label without its placeholder: a cut, or `E_SECRET_OP`, at the call. The entry file's top-level return reaches the host by a call too, so the stack's outputs cross the same way, and a part of them computed from a pending value is a cut at the `return`.

Of the checks phase 0 made at the boundary, two are left. Text that looks like a placeholder and carries no label, which the program built out of one, is `E_PENDING_MANGLED`, and `[object Object]` in a string is `E_OBJECT_AS_TEXT`.

Labels cost little for programs of this kind. A plan of 299 resources (10-3) takes 0.15 s in a debug build, the whole command included and both hooks on, and the scenario as a whole, which applies them twice with throttling and a `kill -9`, takes 23 s where it took 22 on phase 0.

### 3.5 What 0.6.0 got wrong, and 0.7.0 doesn't

On psychoscript 0.6.0 these were wrong and nothing reported them. On 0.7.0 each does what the program means, and a step of `scenarios/00-model` pins it: in `2-pending-values` the six steps from the `typeof` used as data on, in `1-authoring-errors` an output read and never used and one used on another line, and in `4-secret-handles` a method that gives the handle back.

| The program does | On 0.6.0 | Now |
|---|---|---|
| A spread of a pending list or map into an object | `{}` | Pending: what a spread makes carries the labels of what it spread |
| Arithmetic that gives the placeholder's own number back: `Math.min(port, 1024)` | The port, pending | A plain cut at that line |
| A string method that leaves the placeholder as it was: `.trim()`, `.normalize()`, `.slice(0, 1000)` | The value whole. For a handle that is the secret as it is | A plain cut at that line, and `E_SECRET_OP` there for a handle |
| A built-in whose answer's type depends on the text, then a question about the type or about null: `typeof text.split(",")[5]`, `text.match(re) ?? []` | The placeholder's answer | A plain cut at the built-in |

And what phase 0's helpers answered that labels on 0.6.0 couldn't:

| The program does | Phase 0 | On 0.6.0 | Now |
|---|---|---|---|
| `typeof x` or `x !== null` used as data, not in a branch | The declared type, `true` | A plain cut at the call that gets it | The declared type, `true` |
| Arithmetic, or a method | A plain cut at the line that does it | A plain cut at the call that gets the result | A plain cut at the line that does it |
| Reads a name a record doesn't have | `E_NO_SUCH_ATTR` at the line that reads it | At the line that uses what it gave, and nothing when nothing uses it | At the line that reads it, used or not |
| A branch on a variable that holds a template with text around its parts | No cut | No cut when the file binds the name once, to such a template. Otherwise a boolean cut | No cut, however the name is bound |

One thing is still a step further from its cause than it could be. A comparison or a question about text used as data, not in a branch, gives a boolean that carries the label, and a resource or a read that gets it is a plain cut at that call: the hook on derivations leaves a question to the branch that decides on it, so that a branch gets its previews.

### 3.6 What psychoscript was asked for

Five asks went to the psychoscript team from running the engine on 0.6.0. Each arrived in 0.7.0, and the engine uses it.

1. **A hook on derivations, for the labels a host picks** (psychoscript #328, `Runtime::derivations`). Before an operation derives a value from a picked label, the VM asks the host, with the operation, what it took and gave, and its place, and the host lets the result carry the labels, gives the result itself, or ends the run there. The engine's hook (3.3) makes every cut on a computed value a cut at its own line, `key.slice(0, 7)` `E_SECRET_OP` where it is written, `typeof x` data, and sees the methods that leave a placeholder as it was.
2. **Where a labeled part sits in a string** (#329, `LabeledValue::parts`, `Decision::value`). Text joined with `+`, a template, `join` or `concat` says where its labeled parts are, in UTF-16 units. The engine makes `$join` from the parts, whatever the text between them holds, and tells a branch on text with something around its parts, which is never empty, from one on a part alone, however the text was bound.
3. **What made the value a decision is on** (#330, `Decision::origin`). A value an allowed derivation made keeps the operation and what it took, one step back. The engine reads the question from it, `if (x !== null)` and a comparison made on one line and branched on later alike, and the syntax at the decision's place only for a loop's test, a switch, and a value the program got as it is.
4. **The place of a host-items read** (#332). A record's `get` sees the read's own place, so `E_NO_SUCH_ATTR` is at the line that reads, and a read nothing uses is reported too.
5. **Labels on a spread's result** (#331). `{ ...labeledObject }` and a rest pattern make an object that carries the source's labels, also when nothing is copied: a spread of a pending list is pending.

What is left: text that says nothing of where its parts are, which is what `JSON.stringify` writes, is still split at its placeholder text when it crosses back (3.1). Parts kept through `JSON.stringify` would end that, and would be the next ask; nothing in the scenarios needs it yet.

## 4. Plugins and the fake cloud

A plugin is a folder (D10, D21): `manifest.json` (the name and the config schema, with a class per field), `types.json` (props, outputs with shapes, error sets, delete behaviour, create recovery), `plan.js` (a pure `plan()`), `driver.js` (`apply`, `destroy`, `read`, the reads and the identity check the manifest names) and, optionally, `components.js`. `driver.js` and `plan.js` can import other files of the folder. `thermite lock` hashes the folder and copies it into the store; plan and apply load that copy and never the working tree.

A source is a folder, by its path from the directory of the file that names it (D32), which the lock pins by its path from the project root, or `thermite:<name>` for a plugin the binary ships. Those are ordinary plugin folders too, in `plugins/`: `command`, `http`, `build`, `random` and `file`. The binary carries their files, the lock pins their hash with the binary's version, and a pack the store doesn't hold, as on a fresh checkout, is written again from the binary. A source can also be fetched: a folder of a GitHub repository at a ref, an archive at a URL, or a registry name with a version, which is a folder of thermite's own repository at that version's tag (`design.md`, section 5.3). Only `thermite lock` fetches, and a pack is checked against its hash whenever it is loaded.

A driver's functions take one object. `apply` gets the operation (`create` or `update`), the props, the row before the change and the physical name the engine chose, and resolves with `{ outputs }`, plus `physical` when the platform chose the ID and `deferred` for the props it accepted and hasn't applied. `read` gets a physical ID and resolves with `{ props, outputs }` in the shape of the type, or `null` when nothing is there: adopt writes a row from it and refresh compares it with one. It also gets what to compare with, the row on a refresh and the declared props on an adopt, so that it can give a value the platform spells its own way back as the program wrote it. `destroy` gets the row. A read of the program is a function of its own name, or `query` for all of them.

A driver runs in its own VM. It is asynchronous JavaScript over the standard library, psychoscript-std: `fetch`, `crypto`, `env`, `fs`, `process`, `time`, compression and zip. The library is an extension of the one runtime that a driver's VMs are made from (`driver.rs`). Its JavaScript runs once for that runtime, and every call of a driver starts from the state it left. Nothing checks what a driver reaches: a plugin is a trusted dependency (the no-sandbox decision), and the library's scopes for files and hosts are set to the whole machine. A driver may read the clock and draw random numbers, and `Date.now()` and `time.now()` are one clock: the machine's, as the composition root hands it in.

`plan()` runs with no library at all, in every pass, and neither it nor a file it imports may read the clock or draw a random number. A program may not either. Both run in **plan mode** (`planmode.rs`): a runtime without the library, whose clock and whose random source refuse every call (psychoscript's `DisabledClock` and `DisabledRandom`). The scan of a file's source reports a call it can see, with its line, before anything runs. A call it can't see, as in `const { random } = Math`, reaches plan mode and is refused where it is made: `Date.now()`, `new Date()`, `Date()` and `console.time()` throw, as `Math.random()` and `crypto` do. The error has the call's line: `E_NONDETERMINISTIC` for a program, a plugin bug with the place in the plugin's file for `plan()`. To the code it is an error like any other: code that catches it goes on, and gets the same refusal in every pass. A date the code gives is not the clock, and its local time is UTC whatever zone the machine is in: `new Date(2026, 0, 1)`, `new Date(0)`, `Date.parse()`.

A driver holds secret handles and never bytes. A handle is a piece of text to it: the library puts the bytes in where the driver sends that text out (a request, a file, a child's environment), and takes a secret out of what comes in when the driver asks (`fetch` with `seal`, `env.get` and `fs.read` with `{ secret: true }`). The engine checks a driver against its plugin's own promises: an output `plan()` showed as known has to come back equal (`E_PROVIDER_INCONSISTENT`), and an error tag the type didn't declare is a plugin bug (`E_PLUGIN_UNDECLARED_ERROR`). A failure a type declares is an error with a `tag`. An error with one of the engine's codes, `E_OWNED` or `E_RESOURCE_GONE`, says that what the driver found contradicts what the engine believes. After `E_OWNED` nothing of the stack's was made, so no intent stays behind that would make the next run take the resource for its own.

The Cloudflare plugin (`plugins/cloudflare`) is the first for a real API, and nothing in the binary is for it. Its credential chain is its own: the `apiToken` of the instance's config, a handle, then `CLOUDFLARE_API_TOKEN`. Its identity check lists the accounts the token reaches, and a zone a resource names has to be in the instance's account. Its schemas and the tables its `plan()` checks a declaration against are generated from Cloudflare's OpenAPI description; the driver and the refusals are written by hand. [`plugins/README.md`](../../../plugins/README.md) has the rest.

The GitHub plugin (`plugins/github`) is written by hand: repositories and what one holds. Its tests are in its folder, cases and a fake of the API, and `thermite plugin test` runs them against the fake or against GitHub (section 8).

The Latitude.sh plugin (`plugins/latitude`) is bare metal: servers and virtual machines, which a create waits for, and what stands around them. The plugin factory generates it from the API's description, and it has only met its fake (section 9).

`thermite plugin new` writes a plugin's folder from an OpenAPI 3 description (`scaffold/`): the schemas, one driver that works from the operations each type's data names, a fake and a case per type. `thermite plugin test` (`plugintest/`) runs a folder's checks and its cases, each in a project of its own, through plan, apply, a plan that has to be empty, a refresh that has to find nothing, the update and a destroy, and beside that life the checks of what a plugin owes the engine in production: what the driver returns against the schema, `plan()`'s purity, what a change of each prop plans, an adoption, a change made outside the stack, runs killed in the middle of a create, and every call made twice. A run is killed by the journal's own model (`crash.rs`): the engine writes nothing more after a chosen call, or after a chosen write the fake carried out. It serves the folder's `tests/fake.js` on a local port: a pure function from a request and the fake's state to an answer and the next state, run in plan mode in a VM of its own for every request, with a harness around it that keeps the state, counts the writes and is a proxy too. `thermite plugin fake` serves the same fake on its own, until the command is stopped, for a program or a test to run against. `api.md`, section 9.7, has all three.

The fake plugin's driver is generic: it reads each type's behaviour from `types.json`. Its cloud is an HTTP API like any other, which the scenario runner serves on a local port over one JSON file: resources by account, region, type and physical name, data for reads and a secret store. The engine knows nothing about it. A scenario installs **chaos rules** in that file: latency, typed failures (once, n times, every nth call) and crash points, before or after a call. At a crash point the driver ends the thermite process with `kill -9`, so nothing after it runs: no row is written and no lock is released.

## 5. What is left out

- **A registry service.** A source is fetched as an archive over HTTPS: from GitHub, from a URL, and for a registry name from thermite's own repository at a tag. There is no index of plugins, no search and no publishing command, and a git host other than GitHub is reached by the URL of its archive.
- **OS keychain integration.** Local vaults use private key files. D49 scopes each vault to a project, stack and stage. S3 uses KMS envelope encryption. See [backend setup](../../backends.md).
- **Parts of the standard library.** These are psychoscript-std's to add (section 10). `fetch` takes its proxy from `HTTPS_PROXY`, `ALL_PROXY` or `HTTP_PROXY` and ignores `NO_PROXY`. A zip archive is built in memory, with no zip64, and so is a `FormData` body. A sleep holds a thread until it ends, so an `AbortSignal.timeout` costs one for its whole time, also after its request is done. A 307 or a 308 that answers a request whose body is a stream fails the `fetch`: the body went out as it was read, and can't be sent again. A secret is escaped for the text it is written into where the library knows what that text is: a URL, and a request body by its content type (section 7). A streamed body, a file and a child's environment take a secret's bytes as they are, and so does JSON a driver nests inside a JSON string itself.
- **A build cache that machines share** (O33): a build is skipped when its output is still on this machine.
- **Type checking.** A `.ts` program file has its types erased with the oxc parser and runs (`api.md`, section 1.2). Nothing checks the types: that is `tsc`'s.
- **Parts of the plugin commands.** `thermite plugin new` reads an OpenAPI 3 description as JSON, and not YAML or Swagger 2. A case of `thermite plugin test` is a program that works: what a plugin refuses is tested outside its folder. Its `crash` needs the fake: against the API itself a run is killed only right after a call returned.
- **Speed.** Every pass starts a fresh VM, and every row write rewrites the state file. Applying 299 resources evaluates the program 90 to 220 times, once for every batch of calls that lands.

## 6. Where the engine differs from the design

The engine follows D1–D39 and the plugin-runtime decisions (`design.md`, Appendix A), with the differences below and what section 5 leaves out. Where the two differ, `design.md` is the design.

| Decision | The design | The engine |
|---|---|---|
| D6 | `command`, `http` and `build` ship with the binary | Ships the three, and `random` and `file` besides |
| D10, D14 | A plugin source is a local path, git, a URL or the registry | Resolves all four. Git is GitHub's archive of a repository, and the registry is thermite's own repository at a version's tag |
| D10 | `thermite provider new <name> --from <spec>` generates a plugin and `provider test` checks it | They are `thermite plugin new` and `thermite plugin test`, after D21 (D38, O10). The spec is an OpenAPI 3 description as JSON. A test runs the cases in the plugin's folder against its fake or the API, and beside their lives the checks of what a plugin owes the engine in production: schema, plan purity, replace, adopt, drift, a crash in a create and every call made twice |
| D49 | Independent keys per stack and stage | Local files or KMS-wrapped data keys in S3 |
| D24 | thermite never waits for a rollout to finish | Does nothing to wait itself. The fake plugin has types whose waiters wait out a rollout and report a rollback as a typed error (scenarios 02-1 to 02-3) |
| D31 | Labels are a prerequisite. No sentinels and no value matching | Runs on psychoscript's labels and matches no value (section 3). Placeholder text is looked for only in text that says nothing of where its parts are, which is what `JSON.stringify` writes (section 3.1) |

What the engine does where a decision left the form open is in RESULTS.md: `refresh --write`, how a driver reports a deferred change, what `status` prints, the lockfile's format.

## 7. What the first cloud plugin found

`plugins/cloudflare` was written against the engine as it was, and run against Cloudflare: the example through plan, apply, an update, drift and destroy, and small programs for adoption, a resource that is somebody else's, a resource that is gone, both replace orders and a `kill -9` with nine creates in flight. The contract held: nothing in the binary is for Cloudflare. This is what had to change, and what is open.

Changed in the engine and the library:

| What was wrong | What it is now |
|---|---|
| The standard library had no `FormData`, `Blob` or `File`, and a Worker is uploaded as a multipart form | The three are there, in the web's shape, and a `FormData` body goes out as `multipart/form-data` |
| A plan with a diagnostic stopped before its reads were fetched. Its changes were computed against the placeholders of those reads: with one refusal in it, a plan showed every record of a zone as a possible replace | A pass that still asks for reads is run again, whatever it reported |
| Destroy and refresh gave a driver no credential that a program's config held. A stack deployed with `apiToken: thermite.secret(…)` could be applied and never refreshed or destroyed | A row's config has its handles resolved again where their bytes can be had (section 5) |
| An adoption's read didn't see the declaration. A record adopted under a name relative to its zone showed an update, because Cloudflare gives the full name back | `read` gets the declared props on an adopt |
| Drift that only showed in an output was reported and never put back: a namespace thermite named, renamed by hand, has no prop to carry the difference | A type marks the outputs a deploy puts back (`restore`). `thermite refresh --write` records what is live of such an output beside the row's value, and the next plan shows the update that corrects it, with `$outputs.<name>` in its diff. For any other output the live value is recorded and the report says, as `E_DRIFT_UNMANAGED`, that no deploy puts it back |
| The order of a replace was fixed in a type's data. A bucket under a name the program fixes can't be replaced create-first, and the plugin refused the change | `plan()` says the order for one replace (`order`, `api.md`, section 9.4). The type's `replace` is the order when it says nothing, and create-first is the default. The Cloudflare plugin no longer refuses: a bucket or a database that keeps its name is replaced destroy-first, and the plan shows that |
| A credential that came from a plugin's read was not resolved again at destroy and refresh: the field was left out, and the plugin's chain looked at the environment | State keeps the recipe of such a handle, never its value: the read, its arguments and the instance it ran under (`design.md`, sections 4.5 and 7). Destroy, refresh and the delete of a row whose instance left the program run the read again, under that instance rebuilt the same way, and get today's value. The same holds for a secret from a read in a row's inputs, which a command's `destroy` is given again |
| A secret went into a request as its bytes. A Worker's secret binding is a field of a JSON document: a secret that held a quote broke the upload, and one written for it added to the document | A secret is written the way the text around it takes it (`api.md`, section 9.8). The standard library percent-encodes it in a URL, and in a body goes by the request's content type: the content of a JSON string, a form value, and in a multipart body what each part's own type says. JSON a program makes around a handle with `JSON.stringify` is remembered on the handle (`"json": 1` in a plan), so its bytes are escaped once more for each string it stands inside, wherever they end up: a file, a command's input, a request |
| Prop schemas were flat (D30). A prop had a type name, and `bindings` and a record's `data` were `object`: `thermite schema` couldn't say what a binding takes, and `plan()` checked it from a generated table | Props, arguments, outputs and results share one type language (`api.md`, section 9.3): lists, maps, records, enumerations and unions told apart by a field of their own or by one beside them. The engine checks a declaration at every depth, a nested record is strict (`E_NO_SUCH_ATTR`), a secret is marked per field, and the Cloudflare schemas are generated in that form. `plan()` keeps what relates one prop to another |

Open:
- **Retries are the plugin's.** The engine retries only what a resource's `retry` option asks for (I12), so the driver sends a request again itself when Cloudflare says to wait. Sixteen calls in parallel each back off on their own: nothing shares a rate budget.
- **A typed error has no fix.** A bucket that holds objects fails its delete with a tag and a message. What to do about it is in the message, because only a diagnostic and an engine code carry a `fix`.
- **A token with several accounts.** An instance that names no account gets the one its credential lands in (D12). A Cloudflare token often reaches several, and the plugin refuses to choose (O12).
- **`thermite lock` reads every `.js` file of a project** that names `thermite.plugin` for plugin sources (O1). A file that doesn't, a Worker's code or an application's own, is passed over.

Answered since: a value known at plan ordered nothing (I11), and a route that took the name the program gave a Worker needed `dependsOn`. On labels the name says it came from the Worker, and the route waits for it (section 3.1). The example still leaves its names to thermite.

## 8. What the GitHub plugin and the plugin commands found

`plugins/github` was written by hand against the engine as it was, with its tests in its own folder, and run against GitHub: both of its cases with `thermite plugin test --live`, and a round of drift. `thermite plugin new` was run on Cloudflare's description, 2,469 paths, and `thermite plugin test` on all of what it wrote. This is what had to change, what the plugin does about what is open, and what is open still.

Changed in the engine:

| What was wrong | What it is now |
|---|---|
| `plan()` can hand a prop on as an output, and a prop can be pending. The output then stood for the resource the prop came from: what read it waited for that resource, and not for the one whose output it is | An output `plan()` gives as a value that isn't known yet is pending on its own resource (`api.md`, section 9.4) |
| A fake could answer with a status and a body only, and GitHub answers a request for a renamed repository with a redirect | A fake's answer can carry headers |
| `thermite plugin test` ran every case of a folder. The 320 cases of the plugin written from Cloudflare's description take eleven minutes in a debug build: every step of every case loads 2.6 MB of schemas | `--only <text>` runs the cases whose names hold a text: one of the 320 takes under two seconds |

What the plugin does, where the engine leaves it to a plugin:

- **It holds a name back that it knows** (I11). What is in a repository takes the repository's name. A name the program gives is known at plan, and a value known at plan orders nothing: a label would be made before its repository. So the plugin's `plan()` says a repository's name and addresses are known only once the repository exists and for as long as it keeps its name. The cost is a plan that shows `repository` as known after apply where it could show the name. On labels a known name orders what takes it (section 3.1), and the plugin could give it at plan: it doesn't yet.
- **It follows GitHub's redirects itself.** A renamed repository answers to its old name with 301 for a read and 307 for a change. The standard library's `fetch` followed the read and failed on the 307 of a DELETE or of a request with a body, so the driver asks for no redirects and sends the same request on, within the API. psychoscript-std follows both, as the fetch standard says (section 10). The driver still sends the request on itself: it follows a redirect only to the API it was pointed at.
- **It waits out what GitHub is still doing.** A repository can't be renamed or deleted for a moment after it was made or renamed: GitHub answers 409 or 422, and the driver sends the request again, for up to about a minute. The first live run of the drift round found this, and no fake had it.
- **It tries a create again from its look** (I12). A POST that GitHub answers with a 502 may have been taken, so it is not sent twice. The driver runs the whole change again, as the engine does for a resource with a `retry` option: the look finds what the first try made. A live run found this too, on a label made a moment after its repository was renamed.
- **It deletes by identity.** A repository's physical ID is its name, and a name can come to belong to another repository. An update and a delete compare the ID GitHub shows with the one in the row, and leave a repository that isn't the row's alone.
- **It keeps what a repository holds by the repository's ID.** A label, a file and a variable name their repository by its name, as the API does, and the first version replaced each of them when the repository was renamed: a label was deleted and made again, and was no longer on the issues that had it. Now `repository` replaces nothing. A row records the ID of the repository its thing is in (`repositoryId`), and the driver reaches the repository by that ID. A rename shows each thing as an update, which finds the repository of the new name to be the one the row is about and asks GitHub for nothing more. A name that is another repository fails that update with `github.OtherRepository`, before anything is deleted or made, and says what to do: declare the thing under another ID, so that the plan shows a delete and a create. A live run renames a repository whose label is on an issue: the label keeps its ID, the issue its label, and the file gets no second commit.

Open:

- **A move to another parent is found at apply.** A label is in a repository by the repository's name, as it is in the API. Telling a rename from another repository takes a look at GitHub, and `plan()` is pure: a type has no way to say that a prop names the same thing under another name. So the plan shows a change of `repository` as an update, and the driver, which looks, refuses the one that is a move (above). A label could carry the repository's ID with its name, and a plan could show the move as the replace it is: the engine has labels now, and no plugin can give one.
- **A plugin's tests can't show a failure.** A case passes when every step works. `E_OWNED`, a refusal of `plan()` and a credential that is missing are tested from this repository, against a server in the test, and a plugin that lives elsewhere has nowhere to put them.
- **A generated plugin is a start.** The description of an API says what a create takes and what an item looks like. It doesn't say which props replace beyond what an update leaves out, what is secret unless a field is called a password, which failures are worth a tag, or what the platform spells its own way: the folder's README lists them for its author. Cloudflare's description gives 320 types and 640 reads, written in a second. All 320 pass their own case against the fake that was written with them, and none was tried against Cloudflare. The first run had 318 pass, and the two that didn't were the generator's: a field that the forms of a `oneOf` declare differently, and an example that is not of its own schema.


## 9. What the first real use found

The first real use is DNS, Cloudflare and bare metal at Latitude.sh from one program. For it `plugins/cloudflare` got zones and their settings, tunnels, rulesets and a way to take over a zone that was made by hand, the GitHub plugin's rename was fixed (section 8), and a third plugin was written, `plugins/latitude`. `examples/dns-cloudflare-latitude` is the program: a server, and the names that lead to it. The Cloudflare types ran against Cloudflare. The Latitude.sh plugin has only met a fake: nobody has given it an API key.

Nothing below is a decision. Every call a plugin makes here is proposed.

**Since then.** The Latitude.sh plugin this section describes was written in part from Latitude.sh's Terraform provider, which the plugin factory's policy now excludes (`docs/factory.md`). On 2026-12-11 it was replaced by a plugin the factory generated from Latitude.sh's API description alone (`plugins/latitude/README.md` has the audit). What is said below of its servers, reinstalls, waits, refusals and fake is of the plugin it replaced, and the factory now reads a JSON:API description's attributes as props.

Changed in the engine:

| What was wrong | What it is now |
|---|---|
| A resource that is adopted was read inside the pass that declared it, one after the other. A zone of a hundred records was read record by record, in every plan | What a pass adopts is read between passes, sixteen resources at a time, and the pass is run again, as it is for the reads it asked for. A read that fails is the error of the declaration that adopts |
| A secret output of a resource that is adopted stayed the handle of the read that found it. The row held a marker and no ciphertext, and the program a handle that no other run could resolve | The output is the resource's own handle from the read on, and the row holds its ciphertext: a tunnel that is adopted has its token |
| A logical ID was searched for the known outputs of rows, to find one that was built from an output. An ID names things, and names repeat. The loop that adopts a zone's records builds each ID from the record's own ID, which is an output of its row once the row exists. And the full name of the record at a zone's apex is the zone's name, which is in the ID of every record a program names after its host. Both were `E_ID_DERIVED`, the first in the middle of the apply that adopted | An ID is not searched. One that is built from a value that isn't known yet is refused as before: that is a pending value, and no match. Since the engine runs on labels, one that is built from a known output is refused by its label, and the IDs the loop builds from a read's result carry none (section 3.1) |
| A known value that two rows share made a dependency in both directions. A zone's name is the full name of its apex record: after the zone's next update the zone depended on its own record, and a destroy took both at once | A value a row shares with a row that depends on it is its own. Since the engine runs on labels no value is matched: a dependency is what a label says (section 3.1) |
| A row recorded what its change depended on in the pass that dispatched it. By then the values it waited for are known, and a known value carries nothing: a label made after its repository had no dependency on it, and a destroy could delete the repository first | A row also keeps what the approved plan showed its change to wait for |
| A plugin's fake was served inside `thermite plugin test` only, where a case can do nothing but pass (section 8) | `thermite plugin fake` serves it on its own. `crates/thermite/tests/latitude.rs` drives the binary against it: a failure, a refusal, a server that is somebody else's |
| `thermite plugin test --live` ran every case of a plugin against its API. A case that deploys a server would have been paid for by whoever left `--only` out | A plugin's `tests/test.json` names the cases that are kept to its fake (`fakeOnly`). A live run passes them over and says so, and one that asks for such a case by name is refused |

What the plugins do, where the engine leaves it to a plugin:

- **A zone is taken over by a loop over a read.** `dns.findRecords` gives every record with `adopt`, the ID to adopt it by, and `props`, the props that declare it as it is. The program loops, and the plan shows one adoption per record and no change. A read that hands a program the declaration of what it found is how a plugin offers bulk adoption without a command of the engine's (D26).
- **A setting that is always there is taken over, and put back.** A zone's setting can't be made or deleted. `zones.Setting` records what the setting was when the stack took it, as an output, and deleting the resource puts that back: a destroy leaves a zone as it was found.
- **What the API has as a convention is a prop.** A tunnel's configuration has to end with a rule that takes everything. That is `catchAll`, with a default, and not a last element the program has to remember.
- **A rule's own fields are spelled as a program spells them, and what is inside them as the API does,** as with a Worker's bindings: an action's parameters can hold a map whose keys are a header's name, and respelling them would change it.
- **A server is never deployed twice.** A create looks for a server of its hostname in its project, and one that this stack didn't deploy stops it (`E_OWNED`), although Latitude.sh would take a second. What a create that failed half-way left is found the same way. A server whose deployment fails is deleted by the driver: it costs money and is of no use.
- **What erases data needs the program's word.** A change of a server's operating system, keys or first-boot script is a reinstall. `plan()` refuses it until the program says `allowReinstall: true`. Latitude.sh's Terraform provider has the same switch, on unless it is turned off. `protect` is the engine's, and covers a delete and a replace: a reinstall is an update to the engine.
- **A replace under a fixed name is destroy-first.** A server's plan and site replace it, create-first, so that the records move to the new addresses before the old server goes. Under a hostname the program fixes, the new one would be taken for the old: `plan()` says destroy-first for that replace (section 7).
- **A refresh takes the program's word for what a difference would destroy.** What a server was deployed with is not compared: the API keeps what its next reinstall would be given, which is no account of what is on its disks, and a difference would plan a reinstall. What can't change while a thing lives is not compared either: a machine's site, the project a network is in. A difference there could only be in how the API spells it, and would plan a replace. The price is that an adoption doesn't check these against the program.
- **A long create waits in the driver.** A server deploys for ten minutes or more. The driver looks at it with a wait that grows from a quarter of a second to ten seconds, for up to an hour, and a wait that runs out is a transient typed error: the same command finds the server by its hostname and goes on, and so does the option `retry`.
- **What the platform does after it answered is waited for by the resource that asked.** Latitude.sh deletes a virtual machine, takes a server out of a network and releases a project's addresses a while after its API said so, and refuses what comes next until then. The delete of the machine waits until it is gone. The delete of a network or of a project is sent again while the refusal is the one that passes. The engine only knows that one delete comes after another.
- **What has no name is not guessed at.** A create that an interrupted run may have finished finds its resource again by a name, or by what the program says of it. An elastic IP has neither: the address is Latitude.sh's to choose. The next run stops with `E_OWNED` and the addresses the server has, and the one that is the stack's is adopted. `E_OWNED` drops the intent, so the run after that makes a new one. D23 has no word for "this may be mine": the driver answers with the code for "this is somebody else's", and says the rest in the message.
- **A team is a target.** An API key of Latitude.sh is of one team, so `team` is pinned from the key on a stage's first deploy, by its slug, and a key of another team is `E_WRONG_ACCOUNT`.

Open:

- **The Latitude.sh plugin has not met its API.** It is written from the API's description, Latitude.sh's documentation and its Terraform provider, and its fake from the same three, so the plugin and the fake agree with each other and with those accounts, and not necessarily with Latitude.sh. Where the description's schema and its example disagreed the example was right by the Terraform provider every time: a server's site is inside its region. What all three leave open, and the plugin guesses: whether a deleted server is out of its project at once, what a project that still holds a server says to its delete, whether a rule of the program's that repeats Latitude.sh's own SSH rule is kept as a second rule, and whether a server's deploy config follows a reinstall. `scripts/latitude/live.sh` runs the one case that costs nothing, and waits for a key. The cases that deploy a server stay on the fake: thermite's tests never pay for a machine.
- **Another tool's source is the best account of an API.** The description said what a request looks like. What the Terraform provider's comments said was what a driver gets wrong: a virtual machine that can't be read right after it is asked for, a firewall rule the platform adds, a status that is stale for a moment after a reinstall. `thermite plugin new` reads a description. Nothing reads what the description leaves out.
- **`thermite plugin new` on a JSON:API description** writes props that are the envelope: `{ data: { type, attributes } }`. The 24 types it made of Latitude.sh's description load and pass their cases, and none is a surface for a program. Recognizing the envelope, and making the attributes the props, would be a start that is worth keeping.
- **A credential in another tool's file.** After `lsh login` the key is a field of the CLI's JSON config. A driver can read a whole file as a secret, and can't take a field out of one without holding it (O40). The plugin reads the variables, and the file is the user's to hand over.
- **A long wait has one option.** How long a create may take is a constant of the driver. `retry: { attempts }` runs a create that timed out again, which goes on waiting, and nothing says "wait for two hours" (O23).
- **A rate budget.** Taking over a zone reads two requests per record, sixteen records at a time, with nothing that knows Cloudflare's limit of 1,200 requests in five minutes (section 7). Latitude.sh's is 800 reads and 120 writes a minute.
- **What an update destroys is not in the plan.** A reinstall and a move of an elastic IP are updates. The plan shows the props that change, and only the plugin's refusal says that one of them erases disks (D27 has no marker for it).
- **What a resource costs is not in the plan.** A server is paid for from the moment it is asked for, and how it is billed can only go up. The plan shows `billing: "hourly"` as it shows any prop.

## 10. What moving the standard library into psychoscript found

Nothing below is a decision.

The standard library began in this repo, as `crates/thermite-std`. The psychoscript team took it over as `psychoscript-std`, with the same Rust and JavaScript surface, on seams psychoscript has had for it since 0.3.0: extensions, and a clock and a random source that a host gives a runtime. It added scopes for files and for hosts. thermite depends on `psychoscript-std` from crates.io, 0.6.0 on psychoscript 0.8.0 now, and has no copy of the library.

Changed in the engine:

| What it was | What it is now |
|---|---|
| The engine put the library's host functions among a driver VM's globals, and every call of a driver began by running the library's JavaScript | The library is an extension of the runtime that runs drivers. Its JavaScript runs once for the runtime, and a VM starts from the state it left: in a quarter of a millisecond in a debug build, where it took one. What a call leaves on the library's objects is gone for the next call, as before |
| A program's VM and `plan()`'s had no library because the engine handed them no globals | They are made from another runtime, which never had the extension |
| In a driver `time.now()` read the clock the composition root hands in, and `Date.now()` the system's | Both read the one that is handed in |
| A program and `plan()` were kept from the clock and from random numbers by a scan of their source. A call the scan didn't see got the machine's clock and a real random number, and every pass could differ. A date given as local time, `new Date(2026, 0, 1)`, was in the machine's time zone: the same program planned another instant on another machine | Plan mode (section 4). The scan still reports what it sees, with lines |
| Plan mode's clock stood still at the Unix epoch: psychoscript 0.3.0's `ClockProvider` returned a number and couldn't refuse, as its `RandomProvider` could. A read the scan didn't see got 1970 and the code went on. So plan mode's clock and its random source remembered that they were asked, and the engine failed the run when it ended: `E_NONDETERMINISTIC` without a line for a program, a plugin bug without a place for `plan()` | psychoscript 0.4.0's clock answers with a result, as its random source does. Plan mode is psychoscript's `DisabledClock` and `DisabledRandom`, and nothing is remembered. `Date.now()`, `new Date()`, `Date()` and `console.time()` throw where they are called, as `Math.random()` and `crypto` do: a program fails with `E_NONDETERMINISTIC` at the call's line, and `plan()` with a plugin bug that has the place in the plugin's file. Code that catches the refusal goes on, with the same refusal in every pass, where it failed its run before. The time zone is still UTC, so `new Date(0)`, `Date.parse()` and a date given as local time are what they were |
| `fetch` followed a redirect for a GET and a HEAD only | psychoscript-std follows redirects as the fetch standard says: a 307 or a 308 sends the same method and body on, a 301 or a 302 turns a POST into a GET, and a header that authenticates is not sent on to another origin |

What the engine does with what the library offers:

- **The scopes are set to the whole machine.** psychoscript-std can keep `fs` and the directory of `process.exec` to a list of roots (`FsScope`), and `fetch` to a list of hosts, without private addresses (`HttpScope`). A plugin is a trusted dependency: its credential chain reads files under the user's home directory, its fake answers on this machine, and a cloud's metadata service is at a link-local address. `engine.rs` sets both scopes to unrestricted, by name.
- **The library's parts are globals in a driver.** psychoscript-std also names each part as a module, `std:fs`. An `import` in a plugin's file is the engine's (O37): it takes a relative path, and `std:fs` is refused as any other package is.
- **A driver holds what it sends whole.** A driver's VM may make arrays of up to 2^30 elements (`driver.rs`, psychoscript 0.8.0's `Limits::max_array_length`), so a byte array of up to 1 GiB, the most psychoscript-std unpacks from one archive: psychoscript's default stops one that builds 10 MB of bytes, and a function's code, an object or a script is sent whole. A program, `plan()` and a fake keep psychoscript's defaults.

Answered by psychoscript 0.4.0: a clock that can refuse. It was open here while `ClockProvider::now_ms` returned a number. It returns a result now, as `RandomProvider::fill_bytes` does, and an error is thrown at the call (the table above).

Open, for psychoscript:

- **What section 5 lists of the library** is psychoscript-std's now: `NO_PROXY`, zip64, a sleep that holds a thread, and a streamed body that can't follow a redirect.

Nothing thermite's drivers use is missing from psychoscript-std: the plugins, the scenarios and the live runs against Cloudflare and GitHub passed on 0.1.0 unchanged. 0.2.0 differs from it in one place, the result its clock answers with. 0.4.0, on psychoscript 0.6.0, adds the library's parts as modules and fixes to streams and `fetch` that no driver here relies on, and the plugins, the scenarios and the live runs pass on it. So they do on 0.5.0, which goes with psychoscript 0.7.0. 0.6.0, on psychoscript 0.8.0, seals the secret fields of a file and of a command's output (`fs.read` and `process.exec` take `seal`), keeps whatever crypto makes from a secret a handle unless the call says `seal: false`, hashes a body as `fetch` sends it, and makes sealed boxes: the AWS plugin's credential chain and SigV4 and the GitHub plugin's secrets use them, and nothing else changed for the engine.

## 11. What closing the design gaps changed

Dec 11, 2026. The six scenarios that were design gaps, the API benchmark's proposals (`api-benchmark.md`, section 5) and the open items that had an answer in prior art were decided (D32–D39, `design.md`, Appendix A), on Dax's standing rules: v1 is minimal, do what Terraform and Pulumi do when in doubt, leave coordination, rollouts and policy to CI, and say things explicitly for agents.

Changed in the engine:

| What it was | What it is now |
|---|---|
| A local plugin source was a path from the project's root, the same string in every file: `"./plugins/fake"` in `core/thermite.js` too. It was what agents got wrong most in the API benchmark's first run | A path from the directory of the file that names it, as Terraform reads a module's source and as an import is (D32): `"../plugins/fake"` there. `thermite.lock` keys a local source by the folder's path from the root (`project::source_key`), so two strings for one folder are one pin, and a call finds its pin by the file the call is in (`EvalCtx::source_key`). `E_PLUGIN_LOAD` for a path that names no plugin folder gives the path from the file's directory to the folder it most likely means: the one it names from the root, the old way, or the one its last steps name. `thermite lock` no longer scans plugin folders: a plugin's tests are programs of projects of their own |
| A source had to be a literal in the call. `const source = "./plugins/aws"` and `thermite.plugin(source, …)` was `E_PLUGIN_SOURCE` | A `const` at the top of the same file bound to a literal, or to a conditional between literals, stands for it (D33, `source.rs`, `literal_consts`). A name the file binds twice, a `let` and an import are still `E_PLUGIN_SOURCE`: the lock reads nothing it can't see. The same holds for a `thermite.outputs` path |
| Each boolean force site was an assumption of its own. `if (installation)` and `installation !== null && installation !== undefined` made four previews, two of which couldn't happen | One question of one value is one assumption (D34, `eval/decide.rs`, `Ask` and `Known`). A decision says what it asks from its kind and `Decision::origin`: whether the value is truthy, whether it is there (a comparison with null, `??`, `?.`), a question with one answer for every value (`=== undefined`), or another question, which only the same question shares. A pass keeps what its assumptions settle, and the hook on derivations gives a comparison with null that a pass has settled as a plain answer (`eval/derive.rs`), so it can be data in a preview |
| `thermite.outputs` without a stage read the stage being planned | The stage is always written (D36): left out, it is `E_OPTION` with the call that works |
| A delete in a plan didn't name what it deleted, and a destroy forgot a retained resource without saying which | A delete carries `physical`, and a destroy's output lists what it left alone under `left`, with the physical IDs an adopt takes them back by (D37) |
| A `thermite.plugin` call in a plugin's components failed as an unpinned source | `E_PLUGIN_SOURCE`: a plugin's components take the instances they use as arguments (D38, O8) |
| `retain` went before `protect`: a resource that was both was forgotten by a destroy, or when it left the program, with no error | `protect` goes first, as Pulumi checks it before `retainOnDelete` (D39): that is `E_PROTECTED` until `protect` comes off |

Changed in the scenarios: the seven with stacks in subdirectories name the fake plugin `"../plugins/fake"`; the six that were design gaps are marked **out of v1**, a fourth mark the runner counts, with notes that name the decision and what v1 does; 07-6's destroy checks `left`; 00-2 has a step where three questions about one value make two previews. `crates/thermite/tests/paths.rs` pins the paths, a constant source and a stage that is left out.

What a program's author needs is now on one page, [`docs/reference.md`](../../reference.md): the program surface, the rules, the forms of the calls and options, the commands and the errors, without the status notes and the plugin format. The API benchmark's harness takes it with `--reference`: two cheap models wrote 56 of 58 programs right the first time from it, at a quarter of the prompt, against 57 and 58 from `api.md` (`api-benchmark.md`, section 7).

## 12. What Dax's answers changed

Dec 11, 2026. Dax answered what section 11's decisions flagged, by the same rule: follow Terraform and Pulumi. D36 stays as it is: `thermite.outputs` names its stage. The rest is D40–D43 (`design.md`, Appendix A).

| What it was | What it is now |
|---|---|
| No `timeout` in v1 (D35): every call of a driver had the engine's limit of 2h | A type declares `timeouts` for create, update and delete in `types.json`, and the option `timeouts` goes over it for one resource (D40, `timeouts.rs`). The bound is the VM's `timeout_ms` for that call (`driver.rs`, `call_driver_within`). psychoscript's `TimeoutExceeded` is `E_TIMEOUT`, and `apply/change.rs` keeps the intent of a call that ran past its bound, as a crash keeps it. The row records the option, and a change of it is planned as `$options.timeouts` |
| A stage's name wasn't checked: any name was a first deploy | `thermite stage new <name>` makes a stage, `thermite stage ls` lists them, and `thermite init` makes `dev` (D41, `stage.rs`). `Engine::open` refuses a stage the stack doesn't have with `E_STAGE_UNKNOWN`, and the CLI puts the command's `--dir` into its fix. A destroy that leaves nothing writes an empty state, with the serial going on, where it removed the file. `thermite.outputs` of a stage that was made and never deployed, or destroyed, is `E_STACK_GONE` as before. `thermite plugin test` makes its stage itself |
| Nothing prompted | An apply and a destroy ask at a terminal (D42, `crates/thermite/src/ask.rs`): stdin and stdout a terminal, no `--json`, no `CI`. An apply makes its plan, shows it, and applies that plan on `yes`. `--yes` and `-y` skip it |
| `docs/reference.md` was one of two docs the benchmark could give | It is the doc agents get (D43): the binary carries it and `thermite reference` prints it, `thermite init` and `thermite schema` point at it, and the benchmark gives it by default (`--reference docs/design/v3/api.md` for the other) |

Then `thermite stage rm <name>` (D44, `stage.rs`, `Store::remove_stage`): it removes a stage's state and backup, lock, abort, consumer records and saved plans, and its record in the stacks it read, so they can be destroyed. A stage that holds resources is `E_STAGE_NOT_EMPTY`; `--force` removes it anyway, touches nothing outside `.thermite`, and lists what it left under `left` with a `note` that says so. A held lock refuses it either way. `stage ls` lists a stack's stages, and `stage list` is the same command.

The scenario runner makes each stage a step names with `thermite stage new`, before the first step that names it, and the trace records it. The tests do the same in `Project::run`; `run_bare` doesn't, for the tests of the stages themselves. No scenario's expectations changed for it.

Then a create's nonce (D45, `store.rs` `Intent::nonce`, `apply/change.rs`): a create and a replace write a random nonce, a version 4 UUID, into the intent before the plugin call, carry the one an intent of the same operation already holds after a crash, and give it to the driver as `nonce`. An update and a delete carry none. `thermite plugin test`'s twice check stops at a run that fails, also at a failure `tests/test.json` says it knows of, where it used to run the same failing apply again until its 200 rounds ran out (`plugintest/journal.rs`, `chain`). Both are tested in `crates/thermite/tests/plugin.rs`, on the plugin `thermite plugin new` writes.
