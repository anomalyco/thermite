# thermite: design (v4)

Thermite v4 replaces JavaScript-on-psychoscript with **100% Blood compiled to WebAssembly**, executed in-process by `bwasm`. Everything v3 established about honest plans, state, resource keys, backends, encryption and crash recovery stays identical.

Where this document is silent, [`../v3/design.md`](../v3/design.md) still stands. Where they differ, this document wins.

## How to read this

- **Unmarked text is decided** for v4 or follows directly from the v4 architecture.
- **Proposed** marks a concrete shape (such as an option name or fallback behavior) that has not yet been locked across all callers.
- **Open** marks a decision still to be settled; Section 6 collects them alongside the cutover milestones.
- Type names in examples (`aws.s3.Bucket`, `cloudflare.workers.Script`, `random.Id`) are owned by each plugin's catalog.
- Milestones are defined strictly by deliverables and verification criteria, never by calendar or effort estimates.

---

## 1. Core thesis & user-facing UX

### 1.1 One binary, one process, one language

v3 already runs a Blood host (D48), but embeds psychoscript to run JavaScript programs and JavaScript plugin drivers. That split carries two runtimes, two type/error worlds, custom VM taint hooks, and no static checking before a plan runs.

v4 drops psychoscript. The host, the SDK (`tm`), stack programs (`thermite.blood`), and plugin drivers are all Blood. The host compiles guest code to `wasm32-unknown-unknown` and executes it in-process on `bwasm` (pure Blood, zero `unsafe`, `caps: []`). There is still **one `thermite` binary and one process** — no Node, Bun, npm, Terraform provider subprocesses, or gRPC daemons.

### 1.2 Zero user awareness of Blood tooling

An end user (or an agent operating a stack repo) never installs or invokes `blood`, `clang`, or `wasm-ld`, and never manages Blood manifests.

A stack directory contains **only**:

```text
thermite.blood
thermite.lock
```

There is:

- no `package.blood`, `package.lock`, or `workspace.blood` in the stack repo;
- no `.wasm` artifacts committed or written into the repo;
- no `.thermite/` cache folder in repos using S3 or R2 state backends (local-backend state remains the only repo-local data, when configured).

The entire user-facing CLI is `thermite`:

| Command | Purpose |
|---|---|
| `thermite init` | Create `thermite.blood`, `thermite.lock`, and the initial `dev` stage |
| `thermite lock` | Resolve and pin plugin Git commits and content hashes into `thermite.lock` |
| `thermite check` | Type-check `thermite.blood` against locked plugin bindings (no cloud calls) |
| `thermite plan` | Compile/load cached Wasm, run plan passes and pinned reads, emit plan JSON |
| `thermite apply` | Execute an approved/computed plan against the stage with crash-safe journaling |
| `thermite destroy` | Plan and destroy all resources in a stage, leaving the empty stage |
| `thermite schema` | Inspect a plugin's resource/read schemas (`types.json`) as structured data |
| `thermite reference` | Print the typed Blood API surface for a locked plugin or service |
| `thermite update` | Update the `thermite` binary (or check the update manifest) |

(Stage management subcommands such as `thermite stage new` / `rm` carry over unchanged from v3.)

### 1.3 Shared caches & staged workspaces

To compile `thermite.blood` without polluting the repo, `thermite` synthesizes a staged Blood workspace (generated `workspace.blood`, `package.blood`, thin `tm_run` entry shim, and any lazily generated cloud-service bindings) outside the checkout.

Caches are split by owner:

| Cache | Default location | Override | Contents |
|---|---|---|---|
| Blood compiler & package cache | `~/.cache/blood` | `BLOOD_CACHE_DIR` (and `BLOOD_PKG_CACHE` for fetched packages) | Fetched Git packages, K2 store artifacts, compiled Blood/Wasm increments |
| Thermite cache | `~/.cache/thermite/` | `THERMITE_CACHE_DIR` (**Proposed**) | Cached S3/R2 objects, plugin catalog indexes, update manifest, staged workspaces, compiled `.wasm` modules keyed by content hash |

Compiled `.wasm` modules are purely an invisible local build cache. Deleting `~/.cache/thermite/` or `~/.cache/blood` never changes a plan or loses state.

### 1.4 Zero state migration from v3

v4 changes the guest language and execution runtime, not the engine's persistence or contract. All of the following remain **byte- and schema-identical** to v3:

- State journal format, row layout, and serial numbers.
- Resource keys (including `component/` prefixes and exact plugin type names such as `random.Id`, `file.File`, `http.Request`, `command.Command`, `build.Build`, `cloudflare.workers.Script`).
- Plan JSON schema (actions, diffs, `complete`, `undetermined`, cuts, boolean previews, pinned reads).
- State backends: local, S3, and R2.
- Secret encryption / KMS and per-value encrypted state.
- Locking, abort handling, and crash recovery (`upsert`, `read-by-identity`, `recovering` flag).
- Lifecycle options: `adopt`, `protect`, `retain`, `renamedFrom`, `dependsOn`, retries, and timeouts.

An existing v3 stack can switch from `thermite.js` to `thermite.blood` against the same stage state and produce a no-op plan.

---

## 2. Runtime & `thermite_abi = 1`

### 2.1 Compiler seam & in-process `bwasm`

Compilation sits behind a single `WasmCompiler` interface in the host:

1. **Initial implementation (current):** stages a workspace under `~/.cache/thermite/` and shells out to `blood build --target wasm32-unknown-unknown --emit cdylib` linked with `wasm-ld`.
2. **Target implementation (single zero-dep binary):** embeds Blood's compiler and `blood pkg` library API directly, emitting Wasm via the zero-Clang Wasm backend and linking with `ldwasm` in `blood-linker` (see Section 5).

Execution uses `bwasm` in-process:

- Pure Blood, **zero `unsafe`**, `caps: []`.
- Deterministic execution on freestanding `wasm32-unknown-unknown` (no WASI, no ambient syscalls, no threads).
- Host-enforced **fuel**, **linear memory**, and **call-depth** limits on every invocation.
- **Trap-to-error:** any Wasm trap (out-of-bounds memory, `unreachable`, integer overflow, stack exhaustion, fuel exhaustion) aborts only that guest instance and is returned to the engine as a structured error — it never crashes the `thermite` process.

### 2.2 Two guest kinds

Every guest is compiled against `tm` (zero FFI, `caps: []`). Only the host-generated entry shim imports `tm.wasm.HostAbi` and wires the appropriate `Live` layer.

| Guest kind | Lifecycle | Concurrency | Services provided |
|---|---|---|---|
| **Program** (`thermite.blood`) | Fresh Wasm instance per plan/apply pass (and per boolean preview branch) | 1 per pass (deterministic replay) | `tm.Plan`, `tm.Secrets` only |
| **Plugin Driver** (`apply`, `read`, `destroy`, reads) | Fresh Wasm instance per call | Up to **63** parallel instances | `tm.Secrets` + per-plugin `DriverCaps` allowlist |

A plugin's `plan()` function is **pure** (`needs {}`): when invoked, its `DriverCaps` allowlist is empty, so any driver opcode is rejected by the host with `capability_denied` (`-2`).

Because every pass and every driver call gets a fresh linear memory, no mutable state can leak between passes, preview branches, or parallel resource operations.

### 2.3 `thermite_abi = 1` wire contract

All payloads are UTF-8 JSON. The maximum single input or reply payload accepted by the guest shim is **64 MiB** (`MAX_PAYLOAD_BYTES = 67_108_864`).

#### Exports (guest → host)

| Export | Signature | Meaning |
|---|---|---|
| `memory` | Wasm linear memory | Guest memory read/written by host imports during a call |
| `tm_abi_version` | `() -> i32` (as `u32`) | Must return `1`; host rejects mismatches before calling `tm_run` |
| `tm_run` | `(input_len: i32) -> i32` (as `u32`) | Runs one program pass or one driver call; returns a status code |

#### Imports (module `"env"`, host → guest)

On `wasm32`, Blood `[u8]` / `mut [u8]` lowers to `(ptr: i32, len: i32)`.

| Import | Wasm signature | Meaning |
|---|---|---|
| `tm_input_read` | `(dst_ptr: i32, dst_len: i32) -> i32` | Copies the invocation's input JSON into `dst`; returns bytes written, or `< 0` on error |
| `tm_output_write` | `(src_ptr: i32, src_len: i32) -> i32` | Writes the invocation's output JSON to the host buffer; returns bytes written, or `< 0` on error |
| `tm_host_call` | `(op: i32, req_ptr: i32, req_len: i32) -> i32` | Executes opcode `op` with JSON request bytes; returns reply byte length (`>= 0`), or a negative fast-path/error code |
| `tm_reply_read` | `(dst_ptr: i32, dst_len: i32) -> i32` | Copies the most recent `tm_host_call` reply JSON into `dst`; returns bytes written, or `< 0` on error |

Negative `tm_host_call` return codes:

- `-1`: `host_error`
- `-2`: `capability_denied` (opcode not permitted for this guest kind or plugin's `DriverCaps`)
- `-3`: `cut` (fast-path cut without JSON body)
- `-4`: `wait` (fast-path wait without JSON body)
- any other `< 0`: `transport_error`

A return value of `0` represents an immediate `{"ok": null}` with no `tm_reply_read` required.

#### `tm_run` status codes

| Code | Name | Output JSON written via `tm_output_write` |
|---|---|---|
| `0` | `STATUS_OK` | Normal result (stack outputs for a program; driver return value for a driver) |
| `1` | `STATUS_CUT` | `{"id": <u64>, "why": "<str>"}` — plan paused on a pending `Ref` |
| `2` | `STATUS_WAIT` | `{"id": "<str>"}` — plan paused on an uncached read |
| `3` | `STATUS_ERROR` | `{"code": "<str>", "message": "<str>", "fix"?: "<str>", "tag"?: "<str>", "transient"?: true}` |

#### JSON reply envelope (`tm_reply_read`)

Every non-empty `tm_host_call` reply is a JSON object with **exactly one** top-level key:

```json
{ "ok": <any> }
{ "cut": { "id": 12, "why": "pending output of aws.s3.Bucket/assets.arn" } }
{ "wait": { "id": "read:cloudflare.zones.getZone:..." } }
{ "err": { "code": "E_...", "message": "...", "fix": "..." } }
```

#### Opcodes

Program opcodes (`1..15`, exposed via `tm.Plan` and `tm.Secrets`):

| Opcode | Constant | Service op | Purpose |
|---:|---|---|---|
| `1` | `OP_STAGE` | `Plan.stage` | Return active stage name |
| `2` | `OP_INSTANCE` | `Plan.instance` | Instantiate a plugin with JSON config; returns instance ID |
| `3` | `OP_DECLARE` | `Plan.declare` | Declare a resource (`instance`, `type`, `id`, `props`, `options`); returns key + output map |
| `4` | `OP_READ` | `Plan.read` | Execute/lookup a cached data read; replies `wait` when uncached |
| `5` | `OP_REF_LIT` | `Plan.ref_lit` | Allocate a literal `Ref` ID |
| `6` | `OP_REF_JOIN` | `Plan.ref_join` | Allocate a joined string `Ref` ID from literal and `Ref` parts |
| `7` | `OP_REF_GET` | `Plan.ref_get` | Force a `Ref` ID with `kind` (`"value"`, `"bool"`, or `"is_some"`); replies `cut` when pending |
| `8` | `OP_COMPONENT_ENTER` | `Plan.component_enter` | Push a component scope (`id`, optional `renamedFrom`) |
| `9` | `OP_COMPONENT_EXIT` | `Plan.component_exit` | Pop the current component scope; clears `cut_active` when `cut: true` |
| `10` | `OP_SECRET_GET` | `Plan.secret_get` | Look up a named secret handle from the stack/stage store |
| `11` | `OP_SECRET_JOIN` | `Secrets.join` | Join literal, `Ref`, and `Secret` parts into a new host-held secret ID *(also allowed for drivers)* |
| `12` | `OP_SECRET_TRANSFORM` | `Secrets.transform` | Apply a named host-side transform to a secret handle *(also allowed for drivers)* |
| `13` | `OP_ASSET` | `Plan.asset` | Register and content-hash a local file or directory asset |
| `14` | `OP_STACK_OUTPUTS` | `Plan.stack_outputs` | Read another stack's outputs for a given stage |
| `15` | `OP_FAIL` | `Plan.fail_with` | Record a structured plan failure (`code`, `message`, `fix`) |

Driver opcodes (`101..107`, gated individually by the plugin's `DriverCaps`):

| Opcode | Constant | Service | `DriverCap` | Purpose |
|---:|---|---|---|---|
| `101` | `OP_HTTP_FETCH` | `tm.Http` | `http` | Outbound HTTP(S) with host-side secret splicing and optional response sealing |
| `102` | `OP_CRYPTO` | `tm.Crypto` | `crypto` | Random bytes/UUID, host-generated `random_secret`, digest, HMAC/signing on handles |
| `103` | `OP_FS` | `tm.Fs` | `fs` | Stack-scoped `stat`, `read`, `write` (with secret splicing), `list`, `remove` |
| `104` | `OP_ENV_GET` | `tm.Env` | `env` | Read host environment variables (plain or sealed as `Secret`) |
| `105` | `OP_PROCESS_EXEC` | `tm.Process` | `process` | Spawn a local command with explicit `env` and `stdin` (secret handles spliced by host) |
| `106` | `OP_CLOCK` | `tm.Clock` | `clock` | `now_ms` and `sleep_ms` |
| `107` | `OP_ZIP` | `tm.Zip` | `zip` | Create and read zip archives |

---

## 3. Value & control-flow model

### 3.1 `Ref<T>`

A `Ref<T>` is a typed, host-owned handle (`u64` ID) to a value in the plan graph — either a literal, a known resource output, a pending resource output, or a joined string.

- **`@derive(Copy)`:** passing a `Ref<T>` to multiple resources never requires `.clone()`.
- **No `Show`:** `"${bucket.name}"` is a compile error. You cannot accidentally flatten a tracked or pending value into a plain `str` and strip its provenance.
- **Provenance tracking:** on the wire, `Ref<T>` encodes as `{"$ref": id}`. The host attaches the producing resource(s) as dependencies on every resource whose props carry that `Ref`, even when the value is already known at plan time.
- **`Ref"..."` via `@interpolator`:** `tm.Ref"https://${bucket.domain}/v1"` builds a `Ref<str>` through `OP_REF_JOIN`, preserving every hole's provenance without forcing a cut. On stock Blood `0.0.26` (without implicit `T -> Ref<T>` coercion), `tm.Ref"..."` and `tm.Ref.lit(x)` also lift plain values into `Ref<T>`.
- **`.get()?` with `fails { tm.Cut }`:** forcing a `Ref<T>` into a plain `T` calls `OP_REF_GET`. If the value is known, the host returns it and records a **scope-level dependency**: every resource declared *after* `.get()?` in the same enclosing scope (component or root) depends on the forced `Ref`'s producers, because control flow and plain values after `.get()?` may depend on it. If the value is pending, the host returns `cut` and `.get()?` raises `tm.Cut`.
- **Boolean-cut previews (up to 4 combinations):** `FromJson.ref_get_kind()` sends `kind: "bool"` for `Ref<bool>` (and `Ref.is_some` sends `kind: "is_some"` for `Ref<Option<T>>`). When a boolean force site hits a pending value, the host replays the program assuming `true` and `false` and attaches both previews to the cut, sharing assumptions across repeated questions on the same value (v3 D3, D34). Past **4 combinations**, it falls back to a plain cut with no previews.

### 3.2 Scoped cuts & `E_CUT_SWALLOWED`

In v3, every cut stopped the whole program (D17), hiding unrelated resources declared later. In v4, `tm.component` scopes cuts without needing a VM write barrier:

```blood
tm.component("billing") {
    let url = api.endpoint.get()?   // if pending, only "billing" cuts
    let _ = http.request(h, "hook", url: .Plain(url))
    .Ok(())
}

// Still planned and applied in parallel with `api`!
tm.component("static") {
    let _ = cloudflare.r2.bucket(cf, "assets", name: tm.Ref"my-assets")
    .Ok(())
}
```

How it stays sound:

1. `tm.component(id, f)` calls `OP_COMPONENT_ENTER`, runs `f`, and calls `OP_COMPONENT_EXIT(cut: was_cut)`.
2. When `OP_REF_GET` returns `cut`, the host sets `cut_active = true` on the **current scope frame**.
3. While `cut_active` is `true`, the **only** valid next action is `OP_COMPONENT_EXIT(cut: true)` (for a component) or returning `STATUS_CUT` from `tm_run` (for the root scope).
4. If guest code catches `tm.Cut` (via `try`/`catch` or `??`) and calls **any** other opcode — or calls `OP_COMPONENT_EXIT(cut: false)` — the host immediately aborts the pass with **`E_CUT_SWALLOWED`**.
5. Existing state rows under a cut component's prefix are marked `undetermined` (never deleted or mutated), while sibling components that finished cleanly are planned and applied normally.
6. Because `tm.component` takes a closure with no mutable escape into outer resource declarations, and `tm.component_val` returns `Option<T>` (`.None` when cut), unrelated subgraphs keep full parallelism.

### 3.3 `Secret` & `SecretText`

Raw secret bytes **never** enter Wasm memory — neither in a program nor in a plugin driver.

- **`Secret`:** opaque `@derive(Copy)` handle (`{"$secret": id}`). Covers **both** known secrets (e.g. from `tm.secret(name)` or `aws.secretsmanager.get_secret_version`) and pending secrets (e.g. `random.Password.result`).
- **`SecretText`:** opaque text composed of literal, `Ref`, and `Secret` parts (`{"$join": [...]}`), constructed via the `SecretText"..."` `@interpolator` (e.g. `tm.SecretText"postgres://app:${pw.result}@${db.host}/main"`).
- **No `Show`, no `.get()`:** neither `Secret` nor `SecretText` can be printed, formatted, compared for content, or forced in Wasm.
- **Explicit host-side transforms (`OP_SECRET_TRANSFORM`):**
  - `base64` (`Secret.to_base64`)
  - `base64url` (`Secret.to_base64url`)
  - `hex` (`Secret.to_hex`)
  - `gzip` (`Secret.gzip`)
  - `json_escape` (`Secret.json_escape`)
  - `yaml_quote` (`Secret.yaml_quote`)
  - `xml_escape` (`Secret.xml_escape`)

  Each returns a new `Secret` handle whose bytes are computed on the host only when materialized on egress (an HTTP request, a file write, or a child process's `env`/`stdin`).

### 3.4 `Json"..."` tagged strings

Untyped JSON blobs (IAM policies, CloudWatch dashboards, webhook payloads) use the `Json"..."` `@interpolator`. Literal chunks are parsed as JSON structure while interpolated `Ref<T>`, `Secret`, and `SecretText` holes remain embedded wire markers (`$ref`, `$secret`, `$join`) rather than flattened strings. The host validates/serializes the final JSON and applies proper JSON escaping to secret holes on egress.

### 3.5 Reads (`get_*` / `find_*`)

Reads return **plain values**, not `Ref<T>`:

- `get_*` returns `T` (missing resource fails the plan with a structured error).
- `find_*` returns `Option<T>` or `Vec<T>` (missing returns `.None` / `[]`).

Both run via `OP_READ` (`fails { tm.Wait, tm.PlanError }`). On a pass where a read is not yet cached, the host returns `{"wait": {"id": "..."}}`, the guest exits with `STATUS_WAIT`, the host executes the read (batching/parallelizing across rounds when multiple reads are queued), caches the result, and **replays** a fresh program instance. In the finished plan, every read result is **pinned**; `apply` replays strictly from those pins.

Because reads return plain `T`, branching on them and deriving logical IDs from them never causes a cut and never triggers `E_ID_DERIVED`.

### 3.6 Honest comparison with prior art

| Dimension | Terraform (HCL) | Pulumi | Alchemy | Thermite v3 (JS) | Thermite v4 (Blood + Wasm) |
|---|---|---|---|---|---|
| Language & typing | HCL (restricted DSL) | General-purpose (TS/Py/Go/…) | TypeScript | Plain JS (untyped) | Blood (static types, zero-RC, `needs`/`fails`) |
| Unknown values | Implicit `unknown` | `Output<T>` + `.apply(fn)` (`.then()`) | `async`/`await` (runs live) | Implicit tagged JS values | `Ref<T>` + `Ref"..."` + `.get()?` (`await`) |
| Branching on unknowns | `count`/`for_each` error until `-target` | Hides body inside `.apply` callback; preview skips it | No separate honest plan | Whole-program cut + ≤4 bool previews | **Scoped** cut (`tm.component`) + ≤4 bool previews |
| Secret isolation | In-memory (marked sensitive) | In-memory (`Output` flag) | In-memory | Host-only handles (VM hooks) | Host-only handles (type system + Wasm boundary) |
| Runtime footprint | Binary + provider binaries (gRPC) | CLI + language host + providers | Node/Bun + `node_modules` | 1 binary (Blood + psychoscript) | 1 binary (Blood + `bwasm`, 1 language) |
| Static check before plan | `validate` (schema only) | `tsc` / compiler | `tsc` | None | `thermite check` (full types + effects) |

**Why `.get()?` is `await`, not `.then()`:** Pulumi's `Output.apply` forces every computation over an unknown into nested callbacks (`.then()`), and silently omits resources declared inside an unresolved callback during preview. Thermite v4's `.get()?` is direct-style (`await`): control flow stays flat, the compiler marks every force site in the signature (`fails { tm.Cut }`), and the host records an explicit, honest cut (with boolean previews where possible) instead of silently pretending the branch doesn't exist.

**The `E_ID_DERIVED` boundary after `.get()?`:** In v3, psychoscript carried `from:` taint labels on *known* JS strings, so passing a known resource output as a logical ID was caught as `E_ID_DERIVED` even after string manipulation. In v4, `Ref<str>` cannot be passed directly to an `id: str` parameter (compile error!). However, once a program explicitly calls `let s = r.get()?`, `s` is an ordinary, untainted Blood `str` inside Wasm. The host therefore:

- enforces `E_ID_DERIVED` statically before `.get()?` (IDs take `str`, never `Ref<str>`);
- records scope-level dependencies on all resources declared after `.get()?`;
- **cannot** distinguish a `str` produced by `r.get()?` from a literal or read-derived `str` purely by value once forced — without falling back to substring-searching state outputs (which v3 explicitly rejected because names repeat, e.g. DNS apex records).

This is an honest tradeoff of dropping a custom-instrumented VM: `E_ID_DERIVED` is a compile-time type boundary on `Ref<T>`, and the residual post-`.get()?` case is tracked in Section 6 (O2).

---

## 4. Plugin model & distribution

### 4.1 Git-native Blood packages (no registry, no `.wasm` uploads)

Plugins are ordinary Blood packages pushed to Git and pinned by commit/tag + content hash in `thermite.lock`. There is **no plugin registry** and **no `.wasm` upload step**. Each machine compiles a plugin's driver to Wasm on demand and caches it locally in `~/.cache/thermite/` (backed by `~/.cache/blood`).

Every plugin package declares `caps: []`, depends only on `tm` (plus pure Blood packages if needed), and uses zero FFI and zero `std.sys.*`.

### 4.2 Small / handwritten plugins

A small plugin (such as the 5 built-ins: `random`, `file`, `http`, `command`, `build`) is a single Blood package — typically `package.blood` + `plugin.blood` (plus `plugin_tests.blood`):

- `pub fn manifest() -> std.json.Value` — metadata, `config` schema, `caps` (`DriverCaps`), and `types` catalog (matching v3 `manifest.json` + `types.json`).
- `pub fn plan(input: std.json.Value) -> std.json.Value` — optional, **pure** (no `needs`), enforced by the Blood compiler.
- `pub fn apply(input: std.json.Value) -> std.json.Value needs { ... } fails { tm.DriverError }`
- `pub fn read(input: std.json.Value) -> std.json.Value needs { ... } fails { tm.DriverError }`
- `pub fn destroy(input: std.json.Value) -> std.json.Value needs { ... } fails { tm.DriverError }`
- Read handlers (e.g. `file.read_file`, `http.read_url`).
- Typed program-facing API (`new`, resource constructors using Blood's trailing struct-label syntax, `get_*`/`find_*`), requiring only `needs { tm.Plan }`.

Purity is enforced by `needs`: a program calling `random.id(...)` cannot invoke `random.apply(...)` because the program guest is never provided `tm.Crypto`.

Built-in plugin `DriverCaps`:

| Plugin | `DriverCaps` | Notes |
|---|---|---|
| `random` | `crypto` | `random.Password` calls host `random_secret`; bytes never enter Wasm |
| `file` | `fs` | `content` allows secret handles spliced on `write` |
| `http` | `http` | `url`, `headers`, `body`, `json`, `config.token` allow secret handles |
| `command` | `process`, `env` | Passes only `PATH`, `inherit`, and `env`; `env`/`stdin` allow secret handles |
| `build` | `fs`, `process`, `env` | Uses pure `std.crypto.sha256` for `plan()` keys and output hashing (no `crypto` cap needed) |

### 4.3 Huge generated clouds (`aws`, `cloudflare`, …)

Generating and compiling all of AWS or Cloudflare as one monolithic Blood package would blow up compile times and binary sizes. Instead:

1. **Lazy schemas (`types.json` or `types/<service>.json`):** the plugin repo ships `manifest.json` plus either a single `types.json` or per-service `types/<service>.json` files (with optional `types/_defaults.json` for `{ "$defaults": ... }` and `types/_root.json` for flat `<plugin>.<Name>` entries; having both `types.json` and `types/` is rejected). Split plugins let codegen list services from filenames and read only the services a stack references.
2. **Per-service generated Blood bindings:** when staging a stack's workspace, `thermite` runs `v4/codegen` to emit typed Blood bindings **only for the services the stack actually references** (e.g. `aws.secretsmanager`, `cloudflare.workers`, `cloudflare.r2`, `cloudflare.zones`), cached by `(plugin_hash, service, codegen_version)`.
3. **One small generic schema-driven Blood driver:** a single driver Wasm module per cloud plugin handles signing (e.g. SigV4 via `tm.Crypto`), request shaping, XML/JSON encoding, pagination, and error mapping from `types.json` specs — identical in spirit to v3's `plugins/aws/lib/generic.js` and `plugins/cloudflare/lib/generic.js`.

### 4.4 Zero-proxy testing

Because drivers depend on Blood `service`s (`tm.Http`, `tm.Fs`, `tm.Crypto`, `tm.Process`, `tm.Env`, `tm.Clock`, `tm.Zip`) rather than sockets or OS globals, tests `provide` in-memory fake layers directly:

```blood
test "http apply forwards secret bearer token as a marker" {
    provide { FakeHttp } {
        FakeHttpCtl.reply(201, [("content-type", "application/json")], r#"{"ok":true}"#)
        let res = http.apply(input)?
        assert res.get("outputs")?.get("status")?.as_u64() == .Some(201)
    }
}
```

No loopback HTTP server, no ephemeral ports, no temp-dir races, no `std.sys.*` capabilities in `test_caps`, and every test is deterministic and parallelizable under `blood test`.

---

## 5. Upstream Blood blockers (zero-dep single binary)

v4 works end-to-end today behind the `WasmCompiler` subprocess seam on Blood `0.0.26` + Clang + `wasm-ld`. Shipping the **zero-dependency single `thermite` binary** requires these upstream Blood items:

1. **Zero-Clang Wasm emitter + `ldwasm`:** Blood's `wasm32-unknown-unknown` backend currently lowers through LLVM/Clang and links with `wasm-ld`. It needs a self-contained Wasm emitter (in `blood-backend`) paired with `ldwasm` (in `blood-linker`) so end users need neither Clang nor `wasm-ld`.
2. **Embeddable compiler + `blood pkg` library API:** a stable Blood library surface allowing `thermite` to resolve/fetch Git packages, drive incremental checking/compilation, and receive structured diagnostics in-process (replacing the `blood build` subprocess behind `WasmCompiler`).
3. **Trimmed / compressed `std-store`:** today `blood` expects an unpacked `std-store` directory beside the binary. Embedding it inside a single `thermite` binary requires a trimmed (Wasm-guest-only) and compressed `std-store` (e.g. zstd-packed, materialized into `~/.cache/blood` or read in memory).
4. **Public repository visibility:** `blood-backend`, `blood-linker`, and `blood-wasm` must be publicly accessible (or cleanly vendored/released) for open-source builds and CI of `thermite`.
5. **Optional — implicit `T -> Ref<T>` coercion:** a non-blocking ergonomic improvement. Without it, stock Blood `0.0.26` stacks write `tm.Ref"..."` or `tm.Ref.lit(x)` for literal props; with it, plain `str`/`bool`/`i64` literals pass directly to `Ref<T>` fields while preserving `Ref`'s no-`Show` and provenance guarantees.

---

## 6. Open decisions & cutover milestones

### 6.1 Open decisions

- **O1 — Plugin source declaration syntax in `thermite.blood`:** because Blood has no `import` statements, decide whether plugin Git URLs are declared via a top-level directive/attribute, a `thermite lock <source>` command that records `(alias, url, rev, hash)` in `thermite.lock`, or `tm.plugin("github.com/...")` literals scanned before staging (matching v3's static-literal rule).
- **O2 — Post-`.get()?` `E_ID_DERIVED` enforcement:** decide whether to accept the compile-time `Ref<str>` vs `str` boundary (documented in Section 3.6), add a conservative `blood lint` / AST check against using `.get()?` bindings in `id` arguments, or disallow `id` declarations using non-literal strings inside scopes that have forced a `Ref`.
- **O3 — `file.read` on secret-bearing files:** when a `file.File` row's `inputs.content` holds a secret marker, reading plaintext back via `tm.Fs.read` brings those bytes into the driver VM even though the engine ignores the `content` diff. Decide whether the host should return a sealed/redacted marker when `row.inputs.content` is secret (or let `file.read` skip reading content when `row.inputs.content` contains a marker).
- **O4 — *(Settled)* `http` `json` body marker encoding & `tm.Fs`/`tm.Crypto`/`tm.Process` SDK parity:** `http.Request.json` (and any egress payload) containing secret handles wraps the JSON tree in `{"$json": <value>}`. `SecretVault.render_scoped` / `render_json_scoped` recursively substitutes `{"$secret": id}` and `{"$join": [...]}` (accepting both `{"lit": "..."}`/`{"secret": id}` and plain string/`{"$secret": id}` parts) into JSON strings and serializes with `std.json.Value.encode()` on host-side egress so escaping is exact and raw secret bytes never enter Wasm. `v4/sdk` + `v4/sdk-wasm` + `v4/host` are aligned on: `Crypto.random_secret(len, alphabet = "") -> Secret` (host seals raw `HostCrypto` strings into `SecretVault` and returns `{"$secret": id}`), `Crypto.random_bytes(len) -> Vec<u8>` (standard Base64 on the wire), `Fs.write(path, content: std.json.Value, mode: Option<u64>)` (host renders `content` via `render_scoped` before calling `HostFs`), `Fs.read_bytes(path) -> Vec<u8>` (standard Base64 on the wire), `FsStat` (`exists`, `kind: FsKind`, `is_dir`, `size`, `mode`), `Fs.list(path) -> Vec<FsEntry>`, and `ExecResult` (`code: Option<i32>`, `signal: Option<str>`, `stdout`, `stderr`, with `env` and `stdin` rendered via `render_str_scoped` on the host).
- **O5 — `build.Build` `delete.kind` vs `destroy()`:** v3's `plugins/build/types.json` declares `"delete": { "kind": "none" }` while `driver.js` implements `destroy()` to remove `<output>.thermite-build.json`. Confirm whether `delete.kind` should stay `"none"` (sidecar cleanup skipped unless called) or change to `"delete"`.
- **O6 — Parallel read batching under `STATUS_WAIT`:** when a program has two independent `get_*` calls returning plain `T`, the first uncached call immediately exits with `STATUS_WAIT` unless reads are either wrapped in a `tm.all_reads` / deferred batch or executed across sibling `tm.component` scopes (mirroring scoped cuts). Decide whether `tm.component` also catches/collects `tm.Wait` so independent components fetch reads in one parallel round.
- **O7 — `THERMITE_CACHE_DIR` & `BLOOD_CACHE_DIR` precedence:** finalize the exact env-var mapping (including `XDG_CACHE_HOME` and Windows `%LOCALAPPDATA%`) and cache eviction policy for staged workspaces and compiled `.wasm` artifacts.

### 6.2 Cutover milestones

| Milestone | Deliverable | What proves it done |
|---|---|---|
| **M1 — SDK, ABI & `bwasm` host** | `v4/sdk` (`tm`), `v4/sdk-wasm` (`thermite_abi = 1` shim), `v4/host` (`bwasm` + `WasmCompiler` subprocess seam, fuel/memory/depth limits, `cut_active` guard, `DriverCaps` enforcement) | Smoke program and driver compile to `wasm32-unknown-unknown`, run inside `bwasm`, pass `STATUS_OK`/`CUT`/`WAIT`/`ERROR`, trap-to-error, `E_CUT_SWALLOWED`, and `capability_denied` tests |
| **M2 — Built-in plugins & codegen** | `random`, `file`, `http`, `command`, `build` wired directly against `v4/sdk` (removing `tm_stub`); `v4/codegen` emitting per-service Blood bindings from `types.json` | `blood check` and `blood test` pass for all 5 plugins against fake layers and through `bwasm`; codegen passes on `aws` and `cloudflare` `types.json` |
| **M3 — Engine integration & CLI** | `thermite` engine dispatches `thermite.blood` and Wasm drivers alongside (behind a flag or entry-file detection) v3, with staged workspaces in `~/.cache/thermite/`, `thermite check`, and `thermite reference` | Full v3 scenario/parity suite passes on `thermite.blood` stacks (cuts, ≤4 boolean previews, scoped component cuts, 63-way parallel driver calls, crash recovery, S3/R2 + KMS, no `.thermite/` or Blood manifests in repo) |
| **M4 — Cloud plugins & real-stack parity** | Generic Blood drivers for `cloudflare`, `aws`, `github`, `latitude` (and remaining first-party plugins); `shop` and `thorn/cache` ported | `shop` and `thorn/cache` `thermite.blood` produce **no-op plans** against live v3 state with zero state migration, and pass apply/destroy in staging |
| **M5 — Drop psychoscript** | Remove psychoscript dependency and JS guest runner; `thermite.blood` is the sole entry format | Repo builds and passes all acceptance, concurrency, and parity tests with zero psychoscript/JS runtime code |
| **M6 — Zero-dep single binary** | Swap `WasmCompiler` to embedded Blood compiler + `blood pkg` + zero-Clang Wasm emitter + `ldwasm` + compressed embedded `std-store` (Section 5) | Clean container with no `blood`, `clang`, `wasm-ld`, or `std-store` installed runs `thermite init/lock/check/plan/apply/destroy` from the single `thermite` binary |