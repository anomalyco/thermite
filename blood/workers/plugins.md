# Plugins: what the Blood host reads of a plugin package

Area: `spec.rs`, `plugin.rs`, `timeouts.rs`, `builtin.rs`, `schema.rs` (branch `blood-plugins`).

## What is ported

| Rust | Blood | Notes |
|---|---|---|
| `spec.rs` (the type language: parse, `to_json`, `shape`, `described`, the checks of a value against a spec) | `spec.blood`, `spec_check.blood` | a spec is a struct (`kind` + members), like `jv.Json`, so trees are built in place; BTreeMaps are Vecs in byte order of the key (`thermite.sorted_order`, `sorted_find`) |
| `plugin.rs` (the data types, `Plugin::load`, `prop_def`, `output_def`, `merge_resource`, `ReplaceOrder`, `DeleteDef`, `ReadDef`, `TypeDef`, `Plugin::ctx`, `Plugins`, `hash_folder`, `hash_files`, `copy_folder`, `PluginError`) | `plugin_types.blood`, `plugin.blood`, `plugin_manifest.blood`, `plugin_fs.blood`, `builtin.blood` (`Plugins`) | |
| the serde derives' messages | `serde.blood`, `plugin_manifest.blood` | see "serde's errors" |
| `timeouts.rs` | `timeouts.blood` | |
| `builtin.rs` | `builtin.blood` | over `thermite.embedded_plugins()` (embedded.blood): `builtins`, `builtin_find`, `builtin_by_hash`, `EmbeddedPlugin.hash`, `.unpack` |
| `schema.rs` | `schema.blood` | `schema_json`; finding the plugins through the lock is the project's |
| (test support) | `plugin_dump.blood` | `thermite.plugin_dump(plugin)`: everything the host reads of a plugin as one JSON value, the form of the Rust dumper's files |

## How it was verified

- **Every plugin folder in the repository** (`plugins/*`, `scenarios/plugins/*`: 11 folders, up to aws's 7.8 MB of `types.json` and 1,116 types) is loaded in Blood and compared with what Rust loads:
  the folder's hash, the plugin's name and type count, the sha256 of the dump (every prop, output, replace order, error, delete, recovery, effect, stateful, nameMax, plan, timeouts, driver
  data, read args and result, the spec in its written form and its shape, the manifest, `raw_types` with `$defaults` taken out the way `serde_json::Map::remove` does it,
  `raw_defaults`; 17.5 MB for aws), and the sha256 of what `thermite schema <plugin> --json` printed. All equal. The goldens are `thermite/testdata/plugins.json` (digests),
  `schema-*.json` (the small plugins' full text). They were made by a Rust program with `thermite-engine` as a path dependency (`/tmp/opencode/dump`, not committed: it prints the
  dump of `Plugin`'s public fields) and by the Rust `thermite` binary on a project that pins all eleven. The test is `every plugin folder of the repository reads as the Rust host reads it`.
- **178 malformed plugin folders** (`thermite/testdata/plugin-errors.json`: the files of each, and what `Plugin::load` / `hash_folder` answered): syntax errors, every serde error the types
  and the manifest can produce, the schema errors, spec errors at every depth, durations, `$defaults`. Each result is the same text in Blood (test `a malformed plugin folder fails to load as Rust says it does`).
- **The parity cases** `parity/cases/schema.json` (12; fixture `parity/fixtures/schema.json`: two built-ins and a plugin of its own that uses most of what a type declares), recorded from the Rust binary
  (`parity/golden/schema/`). `thermite/schema_tests.blood` checks `schema_json` against their stdout and stderr (the unknown-name diagnostics included). The cases can't run through the Blood binary
  until `cmd_schema` is wired (below): the harness says `schema: 0/12` until then.
- **Ported unit tests:** `spec.rs`'s five, `timeouts.rs`'s two (`timeouts.blood`, `spec_tests.blood`), `builtin.rs`'s three and `tests/driver.rs`'s full-schema test (`plugin_tests.blood`); `schema.rs` and `plugin.rs` have none of their own.

## The final output of the checks (in `blood/`)

```
$ blood check
ok: 464 definitions checked
$ blood test
ok passed=30 failed=0 ms=7202
$ blood build thermite.main -o out/thermite
ok: built thermite.main -> out/thermite
$ node blood/parity/parity.mjs --rust .../thermite-blood/target/debug/thermite
parity: 17/31 cases the same (55%)   cli 15/15, project 0/2, reference 2/2, schema 0/12
```

(17 are the ones that were already; the 12 schema cases are mine, recorded, and wait for the wiring.)

## What isn't ported, and why

- **What `Plugin::load` does with the runtime and the parser**, recorded in plugin.blood's header: `load_modules` (driver.js, plan.js and every file they import are prepared by `source::prepare` and
  compiled; a syntax error, `E_IMPORT`, an import that leaves the folder ("the import ./x leaves the plugin's folder") or isn't in it ("it is imported, and it is not in the plugin's folder"), and in the files
  plan.js reaches `E_NONDETERMINISTIC`, fail the load), `driver::loader()`, and components.js's `prepare` (a diagnostic of it fails the load). Blood records which root files exist
  (`Plugin.modules`: the ones of driver.js and plan.js that are files) and holds components.js's text (`Plugin.components`).
- **`component_names`** are the exports of components.js, which Rust takes from the source scan. **Temporary stub:** `thermite.plugin_exports` (plugin.blood) reads `export function|class|const|let|var|default` and
  `export { a, b as c }` lines of the text. It is right for the one components.js in the repository (`scenarios/plugins/site`, which `thermite schema site` lists as `["StaticSite"]`, tested), and is what the merge replaces with the
  source scan's `exports` (`thermite schema` prints them as `components`).
- **`Plugin.loader`** and the compiled `modules` map (runtime values).
- **serde's errors I couldn't reproduce** (everything the 178 cases and the repository's plugins can produce is):
  - a `manifest.json` whose top level is an array with items: serde reads a struct from a sequence too (`["x"]` is a manifest). Blood reproduces `[]` ("invalid length 0, expected struct Manifest with 5 elements") and an array whose first item isn't a string; any other array is "invalid type: sequence, expected struct Manifest at line 1 column <start>". The same for a config field or `auth` given as an array.
  - a `class` that is an object with members (serde reads a variant from a one-key map); `{}` and every non-string value are reproduced ("expected value at line L column C").
  - a manifest that has a semantic error before a syntax error: serde_json reports the first thing it meets, Blood parses the JSON first and so reports the syntax error.
  - a `replace` that is an object (serde: "expected map with a single key"); Blood says "expected string or map" for it as for the other non-strings.
  - Rust's `{:?}` escapes of non-ASCII non-printable characters in `invalid type: string "..."` (Blood escapes `"`, `\`, `\n`, `\r`, `\t`, `\0` and the ASCII controls and keeps the rest), and floats other than the ones `jv` writes as serde does.
  - the OS's text of an I/O error (finding 9): the text of the ten kinds of `IoKind`, and "os error N" for `Other`.
  - `str::trim`'s Unicode white space in durations: Blood trims ASCII white space.
- **Wiring `thermite schema`:** `cmd_schema` is the merge's (it needs the project's `find_project`, `read_lock`, `pinned_plugins`). `stubs_schema.blood` stays until then.

## Choices

- **A `PluginError` becomes a `thermite.Diag`** as `project.rs`'s `resolve` makes it for a folder a program names (the caller that calls `Plugin::load` / `hash_folder` directly): `E_PLUGIN_LOAD`, message = the error's text, fix `fix the plugin folder`
  (`thermite.PluginError.diag`). `plugin_load` and `hash_folder` fail that way, with the signatures the project session codes against. The other callers word it their own way, and so use the `_raw` functions, which fail with
  `thermite.PluginError` (`.text()` is Rust's `Display`): `pinned_plugins` makes `E_PROVIDER_UNLOCKED` "the pack of plugin source {source} can't be loaded: {error}" with fix "run thermite lock"; `install` makes `E_PLUGIN_LOAD` "what {source} gives is not a plugin: {error}" with
  the fix about the manifest; `plugintest` makes the `loads` check's text; the scaffold's is `E_INTERNAL`.
- **`schema_json` takes the sources through the plugin**: Rust's `Plugins.by_source` pairs a source with a plugin, and schema prints it (`"source"`). A `thermite.Plugin` has a `source` field (`""` when loaded), set with
  `thermite.Plugin.with_source(plugin, source)`, and `schema_json` takes the plugins in the order of their sources (what `thermite.Plugins.by_source` is: sorted by source, each with its source set).
- **`Option<&Map>` becomes a null `jv.Json`** in `Checked.value`'s `beside`.
- `Timeouts::or` is `Timeouts.or_defaults` (`or` is a word to avoid), and `timeouts::parse`/`render` are `duration_parse`/`duration_render`.
- Tests that need the Rust host's readings read goldens under `thermite/testdata` and the repository's plugin folders with paths from `blood/` (`../plugins/..`), the directory `blood test` runs in; they write scratch folders in `/tmp/thermite-blood-*` and delete them.

## Files

`blood/thermite/`: `serde.blood`, `timeouts.blood`, `spec.blood`, `spec_check.blood`, `plugin_types.blood`, `plugin_manifest.blood`, `plugin_fs.blood`, `plugin.blood`, `plugin_dump.blood`, `builtin.blood`, `schema.blood`; tests
`spec_tests.blood`, `plugin_tests.blood`, `schema_tests.blood` (the timeouts' are in `timeouts.blood`); `testdata/plugins.json`, `testdata/plugin-errors.json`, `testdata/schema-*.json`; `blood/parity/cases/schema.json`,
`blood/parity/fixtures/schema.json`, `blood/parity/golden/schema/*`; `BLOOD-FINDINGS.md` items 9 and 10. Nothing else was touched (no edit of cli, render, diag, util, config, embedded, jv, runtime, the stubs).

## What other modules call

```blood
fn thermite.plugin_load(folder: str, hash: str) -> thermite.Plugin needs { std.sys.Host } fails { thermite.Diag }       // E_PLUGIN_LOAD
fn thermite.plugin_load_raw(folder: str, hash: str) -> thermite.Plugin needs { std.sys.Host } fails { thermite.PluginError }
fn thermite.hash_folder(folder: str) -> str needs { std.sys.Host } fails { thermite.Diag }
fn thermite.hash_folder_raw(folder: str) -> str needs { std.sys.Host } fails { thermite.PluginError }
fn thermite.hash_files(files: Vec<thermite.PackFile>) -> str                    // PackFile { path: str, content: Vec<u8> }
fn thermite.copy_folder(from: str, to: str) needs { std.sys.Host } fails { thermite.PluginError }
fn thermite.plugin_files(folder: str) -> Vec<thermite.PackFile> needs { std.sys.Fs } fails { thermite.PluginError }
fn thermite.plugin_write_files(to: str, files: Vec<thermite.PackFile>) needs { std.sys.Fs } fails { thermite.PluginError }
fn thermite.PluginError.text(e) -> str ; fn thermite.PluginError.diag(e) -> thermite.Diag      // Rust's Display; the E_PLUGIN_LOAD diagnostic
fn thermite.builtins() -> Vec<thermite.EmbeddedPlugin> ; thermite.builtin_find(name: str) -> Option<EmbeddedPlugin> ; thermite.builtin_by_hash(hash: str) -> Option<EmbeddedPlugin>
fn thermite.EmbeddedPlugin.hash(p) -> str ; fn thermite.EmbeddedPlugin.unpack(p, to: str) needs { std.sys.Host } fails { thermite.PluginError }
struct thermite.Plugins { by_source: Vec<Plugin>, by_hash: Vec<Plugin> }; thermite.plugins_empty(); Plugins.add(mut ps, source: Option<str>, plugin: Plugin); Plugins.get_source(ps, source) / get_hash(ps, hash)
fn thermite.Plugin.with_source(move p, source: str) -> Plugin ; .resource(p, name) / .read(p, name) / .type_def(p, name) -> Option<ResourceDef | ReadDef | TypeDef> ; .has_types(p) ; .has_module(p, file) ; .ctx(p, target: jv.Json) -> str
fn thermite.schema_json(plugins: Vec<thermite.Plugin>, name: Option<str>) -> jv.Json fails { thermite.Diag }     // + thermite.schema_no_lock(dir: str) -> Diag
```

The structs (`plugin_types.blood`): `Plugin { name, hash, manifest, types: Vec<TypeEntry>, raw_types, raw_defaults, modules, components, component_names, source }`; `Manifest { name, contract, config: Vec<ConfigEntry>, ctx, auth }`;
`ResourceDef { props: Vec<PropEntry>, outputs: Vec<OutputEntry>, replace, errors, delete, recovery, effect, stateful, name_max, plan, timeouts, driver }`; `ReadDef { args, result, ephemeral, secret, driver }`; `enum TypeDef { Resource(..), Read(..) }`.
A Rust `BTreeMap` field is a `Vec` of entries in byte order of the name; `thermite.props_find`, `outputs_find`, `Manifest.field` look one up, `thermite.fields_of(props) -> Spec` is `resource::fields_of` (an object spec: its `names` and `fields` are
what `thermite.Checked.fields(c, names, fields, given, path, rule, implied, mut out)` takes). Checks: `thermite.Checked { what, of }`, `.value(c, spec, value, path, rule, beside: jv.Json (null for none), mut out: Vec<Problem>)`, `.check(c, spec, value, rule) -> Vec<Problem>`; `Problem { code, message, fix }`.
Specs: `Spec.parse(raw) fails SpecError`, `Spec.json`, `Spec.shape`, `SecretRule` (`No`/`Required`/`Allowed`; `.parse`, `.json`). Timeouts: `Timeouts { create, update, delete: Option<str> }`, `timeouts_bound(op, own, declared) -> Option<Bound>`, `duration_parse/render`.
Also in my files, usable by others: `thermite.sorted_order(keys) -> Vec<u64>`, `sorted_find(names, name)`, `swap_remove(mut v, key)` (serde_json's `Map::remove` with `preserve_order`), `thermite.members(text, start)` / `line_column(text, pos)` (positions in a JSON text), `debug_str` (Rust's `{:?}` of a string), `io_text`, `pending_refs(value)` (`refs_of(v).pending`), `spec_refs`, `is_marker`.

## Temporary stubs the merge must drop or replace

- `thermite.plugin_exports` (plugin.blood): the line scan of `export`, until the source scan gives `exports`.
- `stubs_schema.blood` (cmd_schema): replace the body with
  `let root = find_project(dir) else fail thermite.schema_no_lock(dir)`, the lock, `pinned_plugins` (which uses `builtin_by_hash` + `EmbeddedPlugin.unpack` + `plugin_load_raw` + `Plugins.add`), then `thermite.schema_json(plugins.by_source, name)`.
  Then `parity/cases/schema.json` runs (and passes, up to what the project port does with the lock and the store) and `--write-passing` records it.

## Blood findings added

9 (`std.sys.IoError` has no message), 10 (`.to_owned()` on a `str` view; `?` on an `Option` in a test).

## Things worth knowing

- Rust's `Map::remove` on a `preserve_order` map is `swap_remove` (serde_json 1.0.157): `$defaults` and `kind` leave and the last member takes their place, which changes `raw_types`'s order (what a driver gets) and which error comes first.
  `jv.Json.remove` shifts: use `thermite.swap_remove` where Rust uses `remove`.
- A `serde_json::from_str` error's position depends on where the deserializer stood: after the key and the space after it for an unknown or a duplicate field, after the closing brace for a missing one, after a scalar for a wrong type,
  at the start of a sequence or a map. `plugin_manifest.blood` has the rules (`man_*`), tested on 60 manifest cases.
