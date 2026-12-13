# Worker report: the bridge (thermite's seam on psychoscript's Blood runtime)

Branch `blood-bridge`. `rt.run` is backed by psychoscript's Blood runtime (anomalyco/psychoscript#386 at 67404d3),
vendored in `blood/pkg/psychoscript` and `blood/pkg/regex`. The binary uses it unless `THERMITE_RUNTIME_TAPE` names a tape.

## At 67404d3 (the latest re-vendor), against 65a2394

Sebastian's 67404d3 fixes all ten items of the review (R1 to R4, `time.sleep` and the fetch path's User-Agent, the
`if`-test Branch place, a host failure's name, the TDZ message, early errors with Rust's `SyntaxError` format, the
fuzz helper out of the tests). Re-vendored with the script (the tests are all left out again), and plugin files are
now compiled as a synchronous module (`comp_compile_module_with`) with a parse error worded by
`diag_format_parse_error`, as Rust's `compile_module` does.

| | 65a2394 | 67404d3 |
|---|---:|---:|
| Parity on tapes | 793/802 | **798/802** (bridge 16/20) |
| On the runtime without tapes (--real) | 367/438 | **436/438** (worker run with additional ID and fingerprint masks; plan 212/212, apply 146/148) |
| Scenarios on the runtime, as specified | 20/58 | **58/58**, 4 of 4 model checks hold |
| Drivers: latitude plan / refresh / destroy | 29 / 0 / 30 of 30 | **30 / 30 / 30** |
| Drivers: github plan / refresh / destroy | 53 / 5 / 53 of 53 | **53 / 53 / 53** |

What is left:

- **bridge (4):** three compile errors worded otherwise than psychoscript Rust ("the pattern is not valid in the PCRE
  engine" for Rust's "Unterminated group", "Illegal break statement" for "Unsyntactic break", "Octal literal in
  strict mode" for "Invalid number"), and the source area's own parser's wording of an unclosed paren.
- **--real (2), both by nature:** the stacks example's `deployment` output, a sha256 of a random ID; and which of the
  Stripe scenario's calls the fake cloud throttles first, which depends on the order they reach it. Others of the
  same kind come and go between runs: the instance IDs of the multi-account scenario (digests of accounts the fake
  cloud numbers in order), and a pin's hash in the SSO scenario.

## How it is built

- **`runtime/ps_backend.blood`:** `rt.run` with the Psychoscript backend calls the runtime's native interface
  (`src/api.blood`): `ps.run_cached` for a driver with psychoscript-std, `ps.run_pure_cached` for a pass,
  `plan()` or a fake. `main` provides `ps.CodeStoreMem` once for the command. The workers inherit that store and
  rebind `rt.PsBackend` for their own host services. Each run gets a fresh VM, bindings, mode and limits; only
  compiled code is shared, keyed by script/module, labels, name and exact source. Tape uses `ps.NoCodeStore`.
  Each run provides two layers. `rt.PsHostOf` is a `ps.Host` whose call, decide, derive,
  resolve and module forward to the run's `rt.Host`. `rt.PsSecretsOf` is a `ps.Secrets` whose split and seal forward
  to `rt.Secrets`. `runtime/ps_convert.blood` converts between `rt.*` and `ps.*`; the shapes match field for field.
  There is no C, no thread and no guard.
- **fetch:** `ps.Host.fetch` goes to `rt.Engine.fetch`. `rt.PsBackend` is provided at `main`, where the network and
  TLS are, and answers https with pkg/http over pkg/tls (system roots, no redirects of its own: the runtime follows
  them). It answers `Unhandled` for plain http, which the runtime then does itself, with `HTTP_PROXY` and `NO_PROXY`.
  Secrets are already split into the request by `ps.Secrets.split`.
- **Needs:** `ps.run_cached` reaches the machine through `std.sys` (`Fs`, `Env`, `Random`, `Process`, `Net`, `Dns`, `Clock`,
  `Time`), which `rt.run` names in its `needs` and the host's `std.sys.Host` covers. No C, no extern service, no
  `--export-rt`: the binary is built as before.
- **The engine's direct functions.** `__thermite_boot`, `__h_entry`, `__h_load`, `__boot`, `__plugin_module`,
  `__h_items` and `__h_label` are Rust's `HostFunction::direct` globals. The seam doesn't have them as globals. They
  are defined on `__ps_module`, `__ps_items` and `__ps_label` in one line put before the script's first line, so no
  line of the script moves. A script that names none of them gets nothing added. `__h_label` labels with
  `pending:<ref>`, as eval/mod.rs does.
- **Two module names, and the small change each needed:**
  - **The entry file.** `__h_entry` asks for `thermite:entry`, and `pass_module` (eval.blood) answers it with the
    entry file's own name and code. A runtime that asks by name can't know the entry's name.
  - **Plugin files.** `__plugin_module(path)` asks for a plugin file by its path in the folder, and `plugin_module`
    (driver.blood) answers with the name `plugin:<name>/<path>`, as Rust names it.
- **Traps:** `ps.run` has no trap boundary, so a Blood trap in the runtime, or in a host callback, ends the process.
  The parity cases and the drivers below hit one (R2).

## Vendoring

`blood/scripts/vendor-psychoscript.sh <rev> [checkout]` copies `blood/psychoscript` and `blood/pkg/regex` of a
psychoscript checkout at a revision into `blood/pkg`, the tests left out, and writes the revision into each
VENDORED.md. Vendored at 67404d3, unpatched. Two things the script does:

- It keeps `src/tests_thermite_host.blood`, because at 0974a4a `src/main.blood`'s `--fuzz` mode calls its
  `tth_gen_hostile_js`. Without it the package doesn't load (**for Sebastian:** a source file calls into a test file).
- regex's `package.blood` loses its batch of tests, since a batch that matches no file is an error.

## Plugin files compiled at load (Rust: `plugin::load_modules`)

`thermite/plugin_modules.blood`, called from `plugin_load_raw` between the types and components.js as Rust does. It walks
driver.js and plan.js and every file they import, in Rust's order (a stack). Each file is prepared as a module, with
diagnostics filtered as Rust filters them (`E_NONDETERMINISTIC` only in what plan.js reaches). An import that leaves
the folder or isn't in it fails the load. Each file is then compiled by the runtime's compiler (`rt.compile_error` in
`runtime/compile.blood`, `ps.comp_compile`: plain Blood, no host) with `max_source_bytes` = 8 MiB
(`MAX_PLUGIN_SOURCE_BYTES`). The default 256 KiB would refuse `plugins/aws/tests/fake.js` and the large generated files.

Parity area `bridge` (`parity/cases/bridge.json`, fixtures `plugin-load-*`), `thermite lock --json` on a plugin whose
code is broken in one way each, plus one case with the repository's four plugins that don't ship: **11 of 20 the same.**

The same: a well-formed plugin; the repository's aws, cloudflare, github and latitude plugins (all their files compile;
lock takes 0.72 s against Rust's 0.46 s); an unclosed brace; an unterminated string; an import missing; an import
leaving the folder; `node:fs`; `Date.now()` in plan.js (refused) and in driver.js (allowed); a top-level `return`;
an imported file over 256 KiB.

The differences, by cause:

- **Source area, not the runtime (1):** `import-broken`. Thermite's own parser (source.blood) words an unclosed
  paren at the end of a file "Unexpected token", where oxc says "Expected `)` but found `EOF`". The runtime is never
  reached, because prepare fails first.
- **The runtime accepts what psychoscript Rust refuses: its early errors (7).** Each of these compiles in Blood and is
  a `SyntaxError` in Rust (repros are the fixtures; each file is one line):
  - `function f(a, a) { "use strict"; }`: Argument name clash
  - `const r = /(/`: Invalid regular expression: /(/: Unterminated group
  - `const v = await 1` in a module: Top-level `await` is not supported in synchronous modules
  - `class A { constructor() { super() } }`: super() call outside constructor of a subclass
  - `function f() { break }`: Unsyntactic break
  - `let a = 1\nlet a = 2`: Identifier 'a' has already been declared
  - `function f() { "use strict"; return 017 }`: Invalid number
- **The runtime refuses what Rust accepts (1):** `function f() { let = 3 }`. In sloppy mode `let` is an identifier,
  so `let = 3` is an assignment. Blood says "expected a binding name or pattern".
- **Message shape.** Where both refuse, Rust's message (`Diagnostic::message_lossy`) is
  `SyntaxError: <message>. Code must be plain JavaScript written as a program body.\n    at plugin:x/driver.js:L:C\n\n<a
  frame of the source with a caret>`. The Blood compiler's is the bare message, with no kind, no location and no frame
  ("expected a binding name or pattern"). So no compile error of the runtime's matches Rust's text. The cases above
  that are the same are all failures thermite finds before compiling.

The whole parity run is 616 of 625. The 9 that differ are all `bridge` cases; every case that passed before still passes.

## The shim (superseded)

Commit 0c439b83 kept a first bridge to PR #386 at 4f77091. It worked through C function pointers: a shim handed the
runtime the addresses of thermite's own exports, the VM ran on a thread of its own with a setjmp guard per run, and
there were JavaScript stand-ins for modules, plan mode, namespaces and host items, with plan-mode re-runs answered from
a journal. 0974a4a's native `ps.run`/`ps.Host`/`ps.Secrets` replaces all of it, and it is out of the tree.

## End to end on the runtime

### Parity tape cases, without their tapes

`node blood/parity/parity.mjs --rust target/debug/thermite --real` runs only the cases with `"tape": true`, with the
Blood side on the runtime and no tape (PARITY.md, "On the runtime, without tapes", says how). At 65a2394, with what
differs by nature masked: **367 of 438 the same**: plan 204/212, refresh 23/23, destroy 52/53, apply 86/148, tape 2/2.
The default run, with tapes, is 793/802: every case of dev's is the same, and the 9 that differ are the `bridge` area's.

What --real masks besides the harness's usual masks, because a run without a tape can't make it the same as Rust's
(parity.mjs, `randomValues` and `untimed`):

- **What the random plugin made:** every text in the outputs of a `random.*` row of the case's state, on each side
  (an ID's hex and base64url, a string, a password's sealed text and its fingerprint), wherever it appears, as
  `<random>`; and when a case has one, its plans' IDs (`"plan"`, `"next"`, `plan sha256:…`, `--plan`), which are
  digests of what holds them.
- **When an apply's calls end:** stdout is compared in any order of lines; an apply outcome's `applied`, `failed`
  and `blocked` are sorted by key, and its `rounds` (how many passes it took, which depends on what had ended) is
  `<n>`. `--diff` shows the lines sorted, so that what it shows is what differs.

Masking took apply from 62 to 86. What a digest of a random value is (the stacks example's `deployment`, a sha256 of
a random ID) is not masked: it can't be told from a real difference without knowing the program.

What 65a2394 fixed of what differed at 0974a4a: `String(x)` is "String" (00-2 step 12), `Object.keys(x)` is
"Object.keys" (00-2 step 11), and a ReferenceError says "Unknown identifier 'x'." (00-1 step 17): those three plan
cases are the same now. A binary operator's derivation is at the expression's start (`===` at 2:5 where Rust has it).

The plan and destroy cases that still differ (9), by cause:

- **An `if` test's Branch decision is at the statement, not the test (4):** probe and probe json, EKS and SSO step 1.
  Rust places it where the test expression starts; Blood still places it at `if`. eval/site.rs finds a comparison
  site at the expression's start, so the cut says "a comparison" where Rust's says "a branch (if or ?:)", and in EKS
  and SSO the cut's `needs` loses the read itself. Repro (`p()` returns a labeled value):

  ```js
  const d = { stdout: p() }
  if (d.stdout === "yes") { 1 } else { 2 }   // the derivation === at 2:5 in both; the Branch at 2:1 in Blood, 2:5 in Rust
  ```
- **An uncaught host failure's message starts with its kind (3):** 00-1 steps 3 and 13, 00-3 step 3: "E_UNKNOWN_TYPE:
  plugin fake has no type, …" where Rust's message is "plugin fake has no type, …". Repro: a namespace path whose
  `resolve` is `Missing`, called and not caught. (A9.)
- **The temporal dead zone's message (1):** 08-3 step 1: "Cannot access a lexical binding before initialization" where
  Rust says "Cannot access 'webUrl' before initialization." (`webUrl; const webUrl = 1`).
- **R1 (1):** destroy of 03-5 step 5: the fake driver throws, and the harness's `catch` loses `fields`.

The apply cases that differ (62):

- **R1, with `time.sleep` under it (58 scenario apply steps, and the timeout example's two):** a driver's
  error is "Unknown identifier 'fields'" (R1), so a typed failure (`fake.command.Failed`, `E_PLUGIN_UNDECLARED_ERROR`,
  a declared rollback, `command.Failed`) prints as `E_PLUGIN_ERROR` and a deploy that retries one doesn't converge.
  With R1 patched out locally (`var`, not committed), what is under it in the scenario plugin is `time.sleep`.
- **The `if`-test Branch place (1):** the probe example's plan after its first apply, whose ID differs because the
  cut's why does (the plan cases above).
- **A digest of a random value (1):** the stacks example's `deployment` output.

### Scenarios

`./target/debug/thermite-scenarios --bin blood/out/thermite`, with apply ported (dev at 9c6b1433) and the runtime at
65a2394: **20 of 58 run as specified** (the runner: "38 did not run as specified"; the Rust binary runs all 58 as
specified, 52 pass and 6 are out of v1), and 2 of its 4 model checks hold. Before apply was ported, 1 of 58 did. The
38 that don't stop where a driver's error is hidden by R1 ("Unknown identifier 'fields'": a typed failure a step
expects is `E_PLUGIN_ERROR`, a deploy doesn't converge) or where a type of the scenario plugin has a latency
(`time.sleep`); the steps before that run as specified.

### Drivers against the plugins' fakes

`node blood/parity/drivers.mjs <plugin>` stands in for `plugin test`, which isn't ported. For each case of a plugin's
`tests/`, the Rust binary serves the fake and applies the case. Both binaries then run `plan --json` (plan.js and the
reads) and `refresh --json` (each driver's read), and their outputs are compared. Finally the Blood binary destroys
the case (each driver's delete), and the Rust binary's refresh afterwards has to find nothing.

| Plugin | Cases | Applied by Rust | plan the same | refresh the same | Blood destroy ok | gone after |
|---|---:|---:|---:|---:|---:|---:|
| latitude | 30 | 30 | 29 | 0 | 30 | 30 |
| github | 53 | 53 | 53 | 5 | 53 | 53 |
| aws | 92 | 92 | 90 | 0 | 16 | 16 |
| cloudflare (the first 120 of 672, by name) | 120 | 120 | 119 | 9 | 120 | 120 |

(At 0974a4a; R1 to R4 are unchanged at 65a2394. `.update.js` cases are left out: they are second steps of a case.)
aws's deletes fail too: R1 hides it, and under R1 every one of the eight tried with `var` is R3 (`generic.js:582`,
`input.prior?.outputs?.[driver.name]`) or R4 (`generic.js:220`). Every delete ran on the runtime and left nothing
behind. Every plan but latitude's `reads.js` and cloudflare's `adopt.js` (reads, which fail as R3) is the same. Refreshes fail on R1, R2 and R3. Of cloudflare's 111 refreshes that differ, 95 end the process in R2's trap (exit 101), and 16 are R1.

What the differences are:

- **R1, lexical declarations in a catch block are lost (runtime bug).** thermite's driver harness (driver.rs's CALL)
  declares `const fields` and `const text` in its `catch`, so every driver error turns into "ReferenceError: fields
  is not defined." and the driver's own error is hidden. The same inside a function. `var` works, and so does a
  `const` in a `try` or a `finally`:

  ```js
  try { throw 1 } catch (e) { const x = 1; x }   // Blood: ReferenceError: x is not defined. at <program>:1:35
                                                 // psychoscript Rust: Null, no error
  ```
- **R2, a computed optional member assigned to a binding traps the VM (runtime bug).** The process dies with a trap
  and no outcome:

  ```js
  const o = { a: 1 }; const r = o?.["a"]; r
  // blood trap: bounds_check in vm_exec_loop (expr 895): index 1 out of bounds for len 1. Rust: 1
  ```

  The drivers hit it: in a refresh of latitude's and github's types, `thermite refresh` died with
  "index 32 out of bounds for len 32", exit 101.
- **R3, a computed optional member gives the wrong value or throws (runtime bug).** Both are fine in an arrow function
  that returns the member directly, `[o].map((x) => x?.["a"])`:

  ```js
  const o = { a: 1 }; const k = "a"; o?.[k]                       // Blood: undefined. Rust: 1
  function f(o, k) { return String(o?.[k]) } f({ a: 1 }, "a")     // Blood: TypeError: undefined is not a function. Rust: "1"
  ```

  latitude's `lib/generic.js` (`item?.[field]`, lines 198, 244, 280) and github's driver use the pattern in every
  read. That is why the refreshes fail where the deletes, which don't, succeed. With R1 patched out of the harness
  locally (`var` for `const`, not committed), the errors under it are all R3:
  - latitude: "undefined is not a function" at `generic.js` 280:124 and 244:46, and "Cannot read properties of
    undefined (reading 'id')" at 198:79
  - github: 34 "undefined is not a function", 14 "Cannot read properties of undefined"

## Release comparison on 67404d3

The reference is `cargo build --release --locked -p thermite`. Both Blood binaries use the default optimized
`blood build thermite.main`, the same 67404d3 runtime and the in-place hooks of 53dfaa88. The baseline uses the
53dfaa88 host; the integrated build also moves World, sorts the parsed type entries directly into shared storage
and looks up a type by binary search without building a vector of names. No tapes. Three fresh CLI processes
per binary per workload, rotating the order, measuring wall time and the child's max RSS (Linux wait4).
The machine was under load. These are observations, not performance gates.

| Workload | Rust release | Blood before | Blood after |
|---|---:|---:|---:|
| AWS plan, median wall / peak RSS | 0.759 s / 272 MiB | 16.465 s / 1,662 MiB | 0.961 s / 352 MiB |
| 145-resource apply, median wall / peak RSS | 2.416 s / 37 MiB | 22.228 s / 28 MiB | 31.715 s / 22 MiB |

AWS: `plugins/aws/tests/apigateway.ApiKey.js` on copies of one freshly locked project, the reference serving
the plugin's local fake. All nine JSON plans were byte-identical, with five creates.

Scale: a fixed-size slice of 10-3, one VPC and 16 subnet/table/association triples per zone in three zones.
Same seeded availability zones and a fresh local fake cloud per run, no chaos or kill. The original scenario
declares 299 resources and its post-crash recovery count varies. All nine runs converged with 145 applied.
Blood's wall times were 22.16/200.97/22.23 seconds before and 31.72/34.53/24.46 after. The memory reduction
also holds here, but this run does not demonstrate a latency win for apply.

## Initial bridge measurements (development Rust build)

A plan of one aws case (plugins/aws/tests/apigateway.ApiKey.js) against the plugin's fake, three runs each, the median
(blood/out/speed: measure.py, run.sh; the machine was busy with parity runs, so the ratios count more than the times):

| Binary | Wall | Max RSS |
|---|---:|---:|
| Blood before | 18.4 s | 1,664 MiB |
| Blood, the World moved and not copied | 3.2 s | 1,005 MiB |
| Blood, and a plugin's type data in a shared box | **0.82 s** | **667 MiB** |
| Rust | 0.41 s | 278 MiB |

The plan each prints is the same as Rust's, and tapes (798/802) and --real (436/438) are unchanged.

What changed, and why (both in the pipeline's files, kept narrow):

- **`thermite.EvalBox.put` takes the World by move** (eval.blood): `EvalBoxMem.put` pushed `w.clone()`, a deep copy
  of the World, with every loaded plugin and its type data, on every host call, hook and module of a pass (84 for
  this program). Its callers already gave the World up; only the signature and the push changed.
- **A plugin's type data is in a shared box** (plugin_types.blood, plugin.blood): `thermite.Plugin` held `types` and
  `raw_types` by value (8.3 MB of JSON for aws), and the host copies Plugins often (`ctx_plugin` returns one). Once a
  plugin has loaded, `plugin_load_raw` moves the sorted entries and raw JSON directly into a `std.hot.box_new_shared` box and the Plugin keeps its
  number (`data`). Reads go through `thermite.Plugin.type_def`, `raw_type`, `entries`, `raw_types_all` and
  `type_count`, each taking the box for the length of the read (`try_with_box`, waiting while another thread holds
  it); the call sites in apply_run, eval, eval_declare, eval_read, refresh, schema and plugin_dump use them. The handle lives for the process. Repeated loads in a long-running plugin test need to reuse
  the same data. Type lookup uses binary search on the sorted entries without copying all their names.

Where the 0.82 s goes now: the runtime's share is 70 ms (the pass 69 ms with its nested runs: the driver run 19 ms,
the five plan() runs 2 to 4 ms each). Compiling modules in every run is part of those 70 ms (the driver run is mostly
the compile of its 140 KB of modules), so **precompiled modules would save at most a few tens of ms here: not a real
share of what's left**; the ask (below) can wait. Most of the rest is loading the plugin: parsing its 8.3 MB of
types.json into `jv.Json` and the schema (515 ms measured before; Rust's serde does the same in a fraction).

**The ask for Sebastian, if it comes to matter (not posted):** psychoscript Rust compiles a plugin's files once at load
(`Runtime::compile_module`) and each run evaluates the compiled module (`HostCtx::eval_compiled`); the Blood API
compiles every module again in every run (`__ps_module` asks `ps.Host.module` for source). A `ps.compile_module(name,
code) -> ps.Module` and `ps.ModuleSource.Compiled { module }`, or a cache across runs keyed by name and source, would
make it the same.

## Runtime gaps, as they were at 65a2394 (all fixed at 67404d3 but the three compile messages above)

1. R1: `try { throw 1 } catch (e) { const x = 1; return x }` is "ReferenceError: Unknown identifier 'x'." (also
   `let`, also in a function). thermite's driver harness declares `const fields` in its `catch`, so every driver
   error is hidden behind it.
2. R2: `const o = { a: 1 }; const r = o?.["a"]; return r` traps (bounds_check in vm_exec_loop, expr 910). Under
   ps.run that ends the host process: thermite refresh died this way on latitude's, github's and cloudflare's types.
3. R3: `const o = { a: 1 }; const k = "a"; return o?.[k]` is undefined (Rust: 1);
   `function f(o, k) { return String(o?.[k]) } return f({ a: 1 }, "a")` is "TypeError: String is not a function."
   (Rust: "1"). latitude's, github's, aws's and the scenario plugin's drivers read with `item?.[field]`.
4. R4: `"a.b[0]".match(/[^.[\]]+|\[[^\]]*\]/g)` is "SyntaxError: Invalid regular expression: … the pattern is not
   valid in the PCRE engine" (Rust: ["a", "b", "[0]"]). The aws plugin's lib/generic.js:220.
5. psychoscript-std's `time` has no `sleep` (A7): `await time.sleep(5)` is "undefined is not a function".
6. An `if` test's Branch decision is at the `if` statement, where Rust places it at the test expression (repro above).
7. An uncaught host failure's message starts with "<kind>: ".
8. The TDZ message: "Cannot access a lexical binding before initialization" vs "Cannot access 'x' before initialization."
9. Early errors: the seven files of the `bridge` parity area that Rust refuses compile in Blood; `let = 3` in sloppy
   mode is refused. Compile errors carry no kind, place or source frame.
10. No trap boundary in ps.run.
11. `src/main.blood` calls into `src/tests_thermite_host.blood`.
12. On the `ps.Host.fetch` path the runtime adds no `User-Agent` (`Std.user_agent`), where its own plain http path
    does, so a driver's https request goes out with pkg/http's "User-Agent: blood" where Rust's says
    `thermite/0.0.0`. Not seen in a case (the fakes are plain http).

Fixed at 65a2394, against 0974a4a: a binary operator's derivation and a Logical decision are at the expression's
start; `String(x)` is "String" and `Object.keys(x)` "Object.keys"; a ReferenceError says "Unknown identifier".
Interrupt's new outcome (an unlocated `ExecutionFailure`, "The run was interrupted.") is in no case that differs.
HMAC with a sealed key (SigV4) wasn't reached: the aws plugin's requests fail on R3 and R4 before they are signed.
