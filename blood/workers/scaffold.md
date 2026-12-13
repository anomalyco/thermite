# Worker report: `thermite plugin new` (area: scaffold)

Branch `blood-scaffold`. `thermite plugin new <name> --from <file> [--only <text>]` is ported: the Blood binary writes the
same plugin folder, byte for byte, and prints the same result and the same errors as the Rust one.

## Ported

- `crates/thermite-engine/src/scaffold/openapi.rs`, whole: reading an OpenAPI 3 description (as JSON) into resources:
  `$ref` pointers (serde_json's `Value::pointer` rules), `allOf`/`oneOf`/`anyOf`, the type language (`oa_spec`,
  `oa_merged`), examples that fit their schema (`oa_fits`, the part of `spec::Checked` this reader can reach), samples,
  the resources of the paths, the duplicate-name rules, `servers` and `securitySchemes`.
- `crates/thermite-engine/src/scaffold/mod.rs`, whole except one check (below): `manifest.json`, `types.json` (with the
  reads), `driver.js`, `plan.js`, `lib/api.js`, `tests/fake.js`, `tests/test.json`, a case per type (and an update case),
  `README.md`, the sorted file list, the writes, the result JSON, every error (`E_PLUGIN_NAME`, `E_PLUGIN_EXISTS`, `E_SPEC`
  in its five forms, `E_PLUGIN_WRITE`).
- `--from` file messages are Rust's, `std::io::Error`'s text included (`No such file or directory (os error 2)`,
  `Is a directory (os error 21)`, `Not a directory (os error 20)`).

## Not ported

- **`--from` a URL** fails `E_NOT_PORTED` ("$from can't be fetched: fetching a description is not in the Blood host yet"):
  fetching needs HTTP, a later port. It fails after the name and the folder are checked, as Rust fetches there.
- **`Plugin::load(&folder)`**, the check at the end of `scaffold()` that what was written loads as a plugin (E_INTERNAL when it
  doesn't): the Blood host has no plugin loader yet. It can't fail for what the reader writes (Rust's own tests hold that), so
  nothing is observable without it; the merge that brings the plugin loader should call it where the comment in
  `thermite.cmd_plugin_new` says.
- No temporary stub is left: `stubs_scaffold.blood` is deleted and `cmd_plugin_new` has its signature.

## Files

- `blood/thermite/openapi.blood` (834 lines): the reader. Public: `thermite.Operation`, `thermite.Resource`,
  `thermite.oa_check`, `thermite.oa_server`, `thermite.oa_auth`, `thermite.oa_resources`, `thermite.oa_singular`,
  `thermite.oa_pascal`. Everything else is `oa_*` private.
- `blood/thermite/scaffold.blood` (307 lines): `thermite.cmd_plugin_new` and `sc_*` private helpers.
- `blood/thermite/scaffold_templates.blood` (generated): `thermite.SCAFFOLD_API`, `SCAFFOLD_DRIVER`, `SCAFFOLD_PLAN`,
  `SCAFFOLD_FAKE`, the four files of `crates/thermite-engine/src/scaffold/templates/`. `embedded.blood` belongs to another
  area, so these live in a file of their own, written by `blood/scripts/embed_scaffold.mjs` (`--check` says whether it is
  current). The merge may fold the script into `embed.mjs`.
- `blood/thermite/openapi_tests.blood`: Rust's three unit tests of openapi.rs ported, a pointer test and a test of the
  text helpers (18 tests in the workspace pass).
- `blood/parity/cases/scaffold.json`, `blood/parity/fixtures/scaffold.json`, `blood/parity/golden/scaffold/*.json`, and
  `blood/scripts/scaffold_fixture.mjs`, which writes the first two.
- `blood/BLOOD-FINDINGS.md`: sections 9 to 12 appended.
- `blood/thermite/stubs_scaffold.blood`: deleted.

How the reader differs from Rust's by necessity: Rust walks the description by reference, and Blood can't return a borrow, so a
place in the description is a `thermite.OaNode` (a clone of the value and its JSON pointer from the root). The pointer also
replaces `std::ptr::eq`, which Rust uses to tell whether a field's schema was met twice. A 30 MB description (Cloudflare's)
takes 1.4 s in Blood against 0.6 s in Rust, and writes the same 531 files.

## What the Blood host exposes for other modules

```blood
fn thermite.cmd_plugin_new(dir: str, name: str, from: str, only: Vec<str>, m: thermite.Machine) -> jv.Json needs { std.sys.Host } fails { thermite.Diag }

// the reader, for a later command that wants to read an OpenAPI description (none does yet)
fn thermite.oa_check(root: jv.Json) -> Option<str>                      // why it is not an OpenAPI 3 description
fn thermite.oa_resources(root: jv.Json, only: Vec<str>) -> Vec<thermite.Resource>
fn thermite.oa_server(root: jv.Json) -> Option<str>
fn thermite.oa_auth(root: jv.Json) -> (str, str)                        // header, prefix
```

Nothing outside the area calls anything but `cmd_plugin_new`; it uses `thermite.join`, `thermite.parent`, `thermite.hex`,
`thermite.cmp_str`, `thermite.diag` and `jv`. Nothing was added to the files other areas own.

## Verified

Parity, `node blood/parity/parity.mjs --rust …/thermite-blood/target/debug/thermite --only scaffold`: **46 of 47 cases are the
same**, each comparing stdout, stderr, the exit code and every file under `plugins/`:

- the descriptions Rust's tests use (the shop of `tests/plugin.rs`, both unit descriptions of `openapi.rs`), with `--only` once
  and twice, in the human and `--json` forms;
- `wide.json`, a description that reaches every other branch of the reader (envelope, bearer and key together, 3.1 type lists,
  `$ref` into a path item, an example that doesn't fit, `minimum`, merged enums, two collections of one name, a PUT update,
  `additionalProperties`, a recursive schema, a `$ref` to nowhere, a body that isn't JSON), `odd.json` (non-ASCII names,
  escapes, floats, an integer past an i64), a bearer-only and a key-only description;
- a trimmed copy of **Cloudflare's real description** (the paths of R2 buckets, DNS records and the Secrets Store and the
  schemas they reach, 250 KB), whole and with `--only /r2/buckets` and `--only dns_records`;
- off the parity harness, by hand: the full 30 MB Cloudflare description (all 531 files the same), `--only /r2/buckets` on it,
  and OpenCode's own `packages/protocol/openapi.json` (OpenAPI 3.1, 11 types), `diff -r` clean;
- errors: no `--from`, empty `--from`, a file that isn't there, a directory, a file that isn't JSON (broken, empty, YAML, text
  after the JSON, a byte order mark), a JSON array, Swagger 2, no `openapi` field, no `paths`, `paths` that is an array, no
  resource, `--only` that matches nothing, a name taken (and that the name is checked before the file is read), six bad
  names, `plugins` being a file, `--dir` and a working directory other than the project's.

The one that differs, `scaffold/dir that is not there` (`--dir nowhere`): Rust prints `nowhere/shop.json: No such file…`,
Blood the absolute path, because `thermite.command_dir` in cli.blood resolves a directory that doesn't exist where Rust's
`canonicalize` fails and keeps it as given (BLOOD-FINDINGS.md, item 12). It is cli.blood's, outside this area; the case stays as
the report of it.

Final output of the checks in `blood/`:

```
$ blood check
ok: 280 definitions checked
$ blood test
ok passed=18 failed=0
$ blood build thermite.main -o out/thermite
ok: built thermite.main -> out/thermite
$ node blood/parity/parity.mjs --rust …/thermite --only scaffold
parity: 46/47 cases the same (98%)
```

(The whole harness: 63 of 66 cases the same, the other two being `project/status outside a project`, a stub of another area.)
`passing.txt` is not touched: the merge should add the 46 `scaffold/…` ids that pass (`--write-passing`).

## Blood findings added (BLOOD-FINDINGS.md)

- 9. `std.sys.Fs.make_dir_all` under a file fails `Exists`, where Rust's `create_dir_all` says `Not a directory`; worked around in `sc_make_dir_all`.
- 10. `test` can't name a variable (a reserved word, like `namespace`).
- 11. `std.sys.IoError` keeps a kind and not the errno, so `std::io::Error`'s text (`EPERM` against `EACCES`, any other code) is rebuilt by hand in `sc_io_text`.
- 12. `std.sys.Fs.resolve` of a path that isn't there succeeds, so cli.blood's `command_dir` differs from `canonicalize().unwrap_or(dir)`.

The section numbers follow item 8, the last on this branch; another worker's findings may use the same numbers, and the merge
renumbers.