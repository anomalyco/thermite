# Worker report: project, stages and the local store

Area: `store.rs`, `project.rs`, `stage.rs`, what `engine.rs` needs to open a stack (`usable_project`, `Engine::open`
and `open_project`'s checks, `state()`, `status()`, `shown_outputs`), `apply/destroy.rs`'s `abort`, and their wiring
in `main.rs`. Branch `blood-project`.

## What is ported

- **The local store** (`store.blood`): `.thermite/` exactly as Rust lays it out. State files written whole (a
  temporary file named after the whole target, then renamed) with the serial raised on every write and the version
  before kept as `.bak`; `has_stage`, `stages`, `list`, `remove_stage` (the state last); locks with leases and
  holders (`create_new`, an expired or own lock taken over, three tries, then "another run"), `renew`, `unlock`,
  `lock_holder`; abort (`request_abort`, `abort_requested`, `clear_abort`); saved plans (`save_plan`, `load_plan` by
  ID or prefix); packs' folder names; consumers (`consumers`, `set_consumer`, no consumers is no file); the project
  key (32 random bytes from `std.sys.Random`, hex, made once, owner-only, published only when no other command made
  one); the local secrets file (an object of names to sealed values, sorted, read leniently as Rust does);
  `sealed`/`as_sealed`. Rust's `io::Error` texts for the errors (`store_io_text`).
- **What the store serializes** (`store_json.blood`): `State`, `Row`, `Intent`, `PluginRef`, `Recipe`, `Replaced`,
  `RunRecord`, and the row's timeouts (`StoreTimeouts`), written in serde's field order with its `skip_serializing_if`s
  (`"run": null`, `"pending": null` kept; `nonce`, `timeouts`, `deferred`, `drift`, `replaced`, `recipes` skipped when
  empty), BTreeMaps sorted (`targets`, `rows`, `uses`, `recipes`), serde_json Maps in their order (`outputs`,
  `drift`). Read as serde's derive reads: members in the document's order, each value read where it is met, unknown
  fields ignored (denied in `Timeouts`), duplicates refused, then missing fields in declaration order; `prune_recipes`
  and `recipes_for` (with value.rs's secret markers, `$join` included).
- **serde's error positions** (`store_doc.blood`): serde_json says where a document's shape is wrong ("unknown field
  `extra`, ... at line 7 column 9"). The text is scanned once more for where each member's key and value are, and each
  error is placed as serde places it: past a key for an unknown or duplicate field, past the closing brace for a
  missing one, past a scalar or at an object or array for a wrong type. Lock and state errors match Rust's byte for byte.
- **thermite.lock** (`project.blood`): `Pin`, `Lock` (deny_unknown_fields), reading (`E_NO_LOCK`, `E_LOCK_FORMAT`),
  writing (temporary file, `E_LOCK_WRITE`), `find_project` (ancestors, the working directory last for a relative
  path, as Rust's `ancestors` end), `usable_project` (`E_NO_LOCK`, `E_BACKEND`, `E_THERMITE_VERSION`), `source_key`,
  the program files' scan (component order, as Rust sorts `PathBuf`s), `hash_files` exactly as Rust (the shipped
  plugins' hashes match the Rust binary's), `store_pack`, `pinned_plugins` (shipped packs written again when missing,
  `E_PROVIDER_UNLOCKED`), `missing_folder`'s fixes, the bare-name fix, `E_PLUGIN_SOURCE`, `E_LOCK_FETCH` for a shipped
  plugin at another version; `cmd_lock` (local folders and `thermite:<name>` built-ins fully; the project ID is
  "prj_" and 4 bytes of `std.sys.Random`, Rust's seed digest only if randomness fails), `cmd_init` (both starters,
  copied from project.rs by script, nothing half-made left, `.gitignore`), `cmd_rename` (`E_PROJECT_NAME` with Rust's
  `{:?}`), `cmd_backend_set`.
- **Stages** (`stage.blood`): `checked_stage` (`E_NO_STAGE`), `stack_of`, `stack_named`, `stage_unknown`
  (`E_STAGE_UNKNOWN`), `cmd_stage_new` (`E_STAGE_EXISTS`, `E_NO_PROGRAM`, `E_ENTRY_AMBIGUOUS`), `cmd_stage_rm`
  (`E_STAGE_UNKNOWN` with the ls fix, `E_APPLY_IN_PROGRESS`, `E_STAGE_NOT_EMPTY`, `--force` with `left` and `note`,
  producers' consumer records dropped), `cmd_stage_list`.
- **Opening a stack** (`engine.blood`): `open_stack`/`open_project` with `Engine::make`'s checks in its order
  (usable project, stage name, stage exists, the key `E_STATE_KEY`, pinned plugins, then every other pack that
  loads), `Opened.state`, `Opened.status`, `Opened.abort`, `shown_outputs`; `cmd_status`, `cmd_abort` (the fix of
  `E_STAGE_UNKNOWN` gets `--dir` as `main.rs`'s `open` adds it).

## How it was verified

- **Parity**: `blood/parity/cases/project.json`, 101 cases over every ported command, text and `--json`, success and
  every error path named above, comparing what each writes (`thermite.lock`, `.thermite/state`, `.thermite/plans`,
  `.thermite/key`, packs, `.gitignore`, entry files). Fixtures: `project` (as given) and 32 new ones, `project-*.json`
  in `blood/parity/fixtures/` (a stage after an apply, a held lock, a hand-written state with every field, local
  plugin folders and each wrong way of naming one, locks and states serde refuses in each way). Goldens recorded with
  `--record` in `blood/parity/golden/project/`.
- **Tests**: `project_tests.blood` (the lock's shape and its errors' positions, a state's round trip and pruning,
  state errors, the shipped plugins' hashes, source forms and keys, path order and `{:?}`, the source stub, shown
  outputs, stage names) and `store_tests.blood` (state, `.bak`, stages, locks with expiry, consumers, the key, abort
  and removal on disk, under /tmp/opencode).

## What isn't, and why

- **Fetched sources** (`github:`, `https://`, `thermite:<name>@<version>` not shipped): `E_NOT_PORTED` ("... has to be
  fetched, and fetching a plugin source is not in the Blood host yet"), unless the pin stands and the store holds its
  pack, which is Rust's path without a fetch. fetch.rs is a later port; `--update` is honoured the same way.
- **Plugin loading and the source scan** are the stubs below: a plugin folder whose manifest has a name locks in Blood
  even when Rust's `Plugin::load` would refuse its types or its code, and the scan finds literals, constants at the
  top of the file and a conditional between two literals, but reports no `E_SYNTAX` and erases no TypeScript.
- **The rest of `Engine`** (the vault, handles, `EvalCtx`, `secret_set`, `hold`, recipes run again) belongs to the
  secrets and eval ports; `Opened` carries the key and the loaded plugins for them.
- Two parity cases differ because of `cli.blood`, not this area: `--dir` naming a directory that isn't there yet is
  kept relative by Rust's `canonicalize` and made absolute by Blood's `Fs.resolve` (BLOOD-FINDINGS.md, 11).
  `project/init under a project` and `project/stage new without a program` show it; the fix is in `command_dir`.
- Two behaviours are the same bytes by a different route (BLOOD-FINDINGS.md, 9): the `.bak` is a copy, not a hard
  link, and the key's mode 0600 is `chmod`'s, published with a copy that fails when the key exists.
- serde reads a struct from a JSON array too (`[ "id", ... ]`); a lock or state that is an array is refused here
  with "invalid type: sequence" where serde would read it positionally.

## Files

New: `blood/thermite/store.blood` (533), `store_json.blood` (548), `store_doc.blood` (282), `project.blood` (958),
`stage.blood` (167), `engine.blood` (211), `stubs_secret.blood`, `plugin_stub.blood` and `source_stub.blood`
(temporary), `project_tests.blood`, `store_tests.blood`; `blood/parity/cases/project.json`, `blood/parity/fixtures/
project-*.json`, `blood/parity/golden/project/*`. Changed: `blood/parity/masks.json`, `blood/BLOOD-FINDINGS.md`.
Deleted: `blood/thermite/stubs_project.blood`.

## Checks

```
$ blood check
ok: 453 definitions checked (synced 9 files) in 890ms
$ blood test
ok passed=24 failed=0 ms=2479
$ blood build thermite.main -o out/thermite
ok: built thermite.main -> out/thermite (45 objects, 21 kept, 24 compiled, 4524ms)
$ node blood/parity/parity.mjs --rust ../thermite-blood/target/debug/thermite
parity: 116/118 cases the same (98%)
  cli: 15/15
  project: 99/101
  reference: 2/2
```

## Parity summary

project: 99 of 101 the same; the two that differ are cli.blood's `--dir` (above). `passing.txt` and PARITY.md's
table are left to the merge (`--write-passing`, `--update-parity`), as every area adds to them.

Masks added to `masks.json`, each random by nature or by the harness: `prj_[0-9a-f]{8}` (a new project's ID, random),
`^[0-9a-f]{64}$` (the whole of `.thermite/key`, random), and `<name>-rust`/`<name>-blood` (the harness runs each side
in a directory named for it, and a new project takes its name from its directory).

## Blood findings added

9. A package without the Ffi capability can't make a file with a mode, or a hard link (`std.os.Libc`).
10. A struct literal is parsed in an `if` condition (`if c == q { .. }`).
11. `std.sys.Fs.resolve` doesn't fail on a path that isn't there, unlike `canonicalize`.

## What other modules call

Store (`store.blood`, `store_json.blood`):

```
struct thermite.Store { root: str }                       // project/.thermite
struct thermite.StoreError { text: str }                  // StoreError's Display
fn thermite.Store.new(project_root: str) -> thermite.Store
fn thermite.Store.pack_dir(s, hash: str) -> str
fn thermite.Store.state_path / lock_path / abort_path / consumers_path(s, stack: str, stage: str) -> str
fn thermite.Store.load(s, stack, stage) -> Option<thermite.State> needs { std.sys.Host } fails { thermite.StoreError }
fn thermite.Store.save(s, mut state: thermite.State) needs { std.sys.Host } fails { thermite.StoreError }   // serial += 1, .bak
fn thermite.Store.has_stage(s, stack, stage) -> bool needs { std.sys.Host }
fn thermite.Store.stages(s, stack) -> Vec<str> needs { std.sys.Host }
fn thermite.Store.list(s) -> Vec<thermite.State> needs { std.sys.Host } fails { thermite.StoreError }
fn thermite.Store.remove_stage(s, stack, stage) needs { std.sys.Host } fails { thermite.StoreError }
fn thermite.Store.lock(s, stack, stage, holder: str, now: u64, lease: u64) -> Option<thermite.LockRecord> ...   // None: taken; Some: who holds it
fn thermite.Store.renew(s, stack, stage, holder, now, lease) ... / unlock(s, stack, stage, holder) / lock_holder(s, stack, stage) -> Option<thermite.LockRecord>
fn thermite.Store.request_abort / abort_requested / clear_abort(s, stack, stage)
fn thermite.Store.save_plan(s, stack, stage, id: str, plan: jv.Json) / load_plan(s, stack, stage, id) -> Option<jv.Json>
fn thermite.Store.consumers(s, stack, stage) -> jv.Json      // sorted object of string arrays
fn thermite.Store.set_consumer(s, stack, stage, consumer: str, names: Vec<str>)
fn thermite.Store.key(s) -> Vec<u8> needs { std.sys.Host } fails { thermite.StoreError }
fn thermite.Store.local_secrets(s) -> jv.Json / save_local_secrets(s, secrets: jv.Json)   // names to sealed text, sorted
fn thermite.store_pack(store, hash: str, paths: Vec<str>, contents: Vec<Vec<u8>>) fails { thermite.StoreError }
fn thermite.sealed(cipher: str, fingerprint: str) -> jv.Json
fn thermite.as_sealed(v: jv.Json) -> Option<thermite.Sealed>   // { cipher, fingerprint }
struct thermite.State { project, stack, stage: str, serial: u64, run: Option<thermite.RunRecord>, targets: jv.Json,
    rows: Vec<thermite.Row> /* sorted by key */, outputs: jv.Json, uses: jv.Json, recipes: Vec<thermite.RecipeEntry> }
fn thermite.State.new(project, stack, stage) -> thermite.State
fn thermite.State.json(s) -> jv.Json / thermite.State.parse(text: str) -> thermite.State fails { thermite.StoreBad }
fn thermite.State.row_index(s, key) -> Option<u64> / put_row(mut s, move row) / remove_row(mut s, key) -> Option<thermite.Row>
fn thermite.State.prune_recipes(mut s) / thermite.recipes_for(config: jv.Json, all: Vec<thermite.RecipeEntry>, mut out)
struct thermite.Row { key, type_name, plugin: thermite.PluginRef, instance, ctx, physical, generation: u64, inputs,
    outputs, deps: Vec<str>, protect, retain, timeouts: thermite.StoreTimeouts, pending: Option<thermite.Intent>,
    deferred: Vec<str>, drift: jv.Json, replaced: Vec<thermite.Replaced> }
fn thermite.Row.is_stub(r) -> bool ; thermite.Row.json(r) ; and .json() of PluginRef, Recipe, Intent, Replaced, RunRecord, StoreTimeouts
fn thermite.store_io_text(e: std.sys.IoError) -> str        // Rust's io::Error text
fn thermite.store_read_text(path) -> Option<str> fails { thermite.StoreError }   // read_to_string, NotFound as None
fn thermite.store_write_whole(path, content) fails { thermite.StoreError }
fn thermite.store_is_file / store_is_dir / store_exists(path) -> bool   // following a symlink
fn thermite.store_sorted_keys(v: jv.Json) -> jv.Json         // a BTreeMap's order, one level
fn thermite.store_sort_strs(mut v: Vec<str>)                 // Rust's str order
```

serde reading (`store_doc.blood`), for any port reading a serde struct: `thermite.SerdeDoc.scan(text)`,
`thermite.SerdeDoc.say(d, bad)`, `thermite.serde_take`, `serde_require`, `serde_str`, `serde_opt_str`, `serde_u64`,
`serde_bool`, `serde_strs`, `serde_map`, `serde_bad_type`, `serde_unexpected`, `serde_ticked`, `serde_path_with`;
the pattern is any `from_doc` in `store_json.blood`.

Project (`project.blood`):

```
const thermite.LOCK_FILE / LOCAL_BACKEND / STARTER_STAGE / REFERENCE_HINT / STARTER / STARTER_TS: str
struct thermite.Pin { name: str, version: Option<str>, hash: str, commit: Option<str> }
struct thermite.PinEntry { source: str, pin: thermite.Pin }
struct thermite.Lock { id, name, thermite, backend: str, plugins: Vec<thermite.PinEntry> /* sorted by source */ }
struct thermite.Project { root: str, lock: thermite.Lock }
fn thermite.find_project(dir: str) -> Option<str> needs { std.sys.Host }
fn thermite.read_lock(root: str) -> thermite.Lock / read_lock_if_any(root) -> Option<thermite.Lock> fails { thermite.Diag }
fn thermite.usable_project(dir: str) -> thermite.Project needs { std.sys.Host } fails { thermite.Diag }
fn thermite.Lock.pin(l, source: str) -> Option<thermite.Pin> ; thermite.Lock.json(l) ; thermite.pins_json(pins) -> jv.Json
fn thermite.source_key(dir: str, source: str) -> str
fn thermite.pinned_plugins(store, lock) -> Vec<thermite.LoadedPlugin> needs { std.sys.Host } fails { thermite.Diag }
struct thermite.LoadedPlugin { source: Option<str>, plugin: thermite.Plugin }
fn thermite.project_hash_files(paths: Vec<str>, contents: Vec<Vec<u8>>) -> str   // plugin.rs hash_files
fn thermite.project_embedded_hash(p: thermite.EmbeddedPlugin) -> str             // builtin.rs Builtin::hash
fn thermite.project_parse_source(source: str) -> thermite.ProjectSource          // fetch.rs parse: kind "folder" | "registry" | "git" | "url" | ""
```

Stages and opening (`stage.blood`, `engine.blood`):

```
fn thermite.checked_stage(stage: Option<str>) -> str fails { thermite.Diag }
fn thermite.stack_of(dir: str, root: str) -> str ; thermite.stack_named(stack) -> str
fn thermite.stage_unknown(store, stack, stage) -> thermite.Diag needs { std.sys.Host }
fn thermite.store_failed(e: thermite.StoreError) -> thermite.Diag       // E_STATE, "make .thermite writable"
fn thermite.stage_entry_of(stack_dir: str) -> str needs { std.sys.Host } fails { thermite.Diag }   // eval::entry_of
struct thermite.Opened { root, lock: thermite.Lock, stack, stage, stack_dir: str, store: thermite.Store, key: Vec<u8>, plugins: Vec<thermite.LoadedPlugin> }
fn thermite.open_stack(dir: str, stage: Option<str>) -> thermite.Opened needs { std.sys.Host } fails { thermite.Diag }   // Engine::open
fn thermite.open_project(dir: str) -> thermite.Opened ...                // Engine::open_project
fn thermite.Opened.state(o) -> thermite.State fails { thermite.Diag }   // E_STATE, empty state when none
fn thermite.Opened.status(o, now: u64) -> jv.Json ; thermite.Opened.abort(o, now: u64) -> jv.Json
fn thermite.shown_outputs(stack: str, outputs: jv.Json) -> jv.Json      // stack is "<stack>@<stage>"
```

Notes for the merge:

- `thermite.StoreTimeouts` is timeouts.rs's `Timeouts` as the store keeps it, named for the store so as not to collide
  with timeouts.blood's; the merge may make them one.
- `thermite.stage_entry_of` is `eval::entry_of`, here until the eval port has it; `thermite.project_parse_source` is
  `fetch::parse`, here until fetch.blood; `thermite.project_hash_files` is `plugin::hash_files` (the stub's
  `hash_folder` calls it; the plugin port may call it too or keep its own).
- The plugin and source interfaces are used as given: `thermite.plugin_load(folder, hash)` and
  `thermite.hash_folder(folder)`, whose `thermite.Diag`'s `message` must be PluginError's text (lock wraps it in
  `E_PLUGIN_LOAD` / `E_PROVIDER_UNLOCKED`, as Rust does); `thermite.prepare(source, file, thermite.FileKind.Entry)`,
  whose `plugin_sources` and `diagnostics` (`E_SYNTAX`, `E_PLUGIN_SOURCE`) lock reads.

## Temporary stubs the merge drops

- `blood/thermite/plugin_stub.blood`: `struct thermite.Plugin { name, hash }`, `thermite.plugin_load` (reads
  manifest.json's name), `thermite.hash_folder` (Rust's, exactly). Replaced by plugin.blood.
- `blood/thermite/source_stub.blood`: `copy enum thermite.FileKind`, `struct thermite.Prepared`, `thermite.prepare`
  (literals, top-of-file constants, conditionals). Replaced by source.blood. Its one test, "the source stub finds what
  lock needs" in `project_tests.blood`, goes with it (or holds source.blood to the same).
- `blood/thermite/stubs_secret.blood`: `cmd_secret_set`'s stub, unchanged, for the vault's port.