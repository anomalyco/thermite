# Working on the Blood host

[PLAN.md](PLAN.md) maps the host modules. Run commands from the repository root unless noted.

## Toolchain

The pinned Blood 0.0.2 compiler and standard library are not yet available in the public upstream repository. Builds currently require an existing copy of that toolchain.

If the checkout omits `blood/pkg/http` and `blood/pkg/tls`, restore them from
the pinned Blood checkout with `BLOOD_REPO=/path/to/blood node blood/scripts/vendor.mjs --restore blood`.
This checks the package hashes before installing missing files.

- Blood 0.0.2: `~/.local/blood/blood`, with a std-store beside it built from the `v0.0.2` tag . `export PATH=$HOME/.local/blood:$PATH`.
- In `blood/`: `blood check` (types and ownership of everything), `blood test` (the tests that reach what changed;
  `blood test -k <text>` by name), `blood build thermite.main -o out/thermite`.
- `./scripts/build.sh` builds `blood/out/thermite`. `./scripts/check.sh` runs local checks.
- `node blood/scripts/vendor.mjs --check` checks the pinned files without network access.

## Blood 0.0.2, the rules that bite

The syntax is 0.0.2's, which `blood guide` prints, not `main`'s newer one.

- **Visibility:** no `pub`; a bare item is public; `priv` hides it from other packages but not from other files of
  this one, so a private helper carries its module's prefix (`store_`, `project_`) or two files collide.
- **Ownership:** a parameter is a read borrow; returning or storing one needs `.clone()` (or a `move` parameter).
  `let` is mutable (never `let mut`); `mut` is written on the parameter and at the call: `f(mut x)`.
  `copy struct`/`copy enum` copy for free; everything else (`str`, `Vec`, structs holding them) is cloned
  explicitly.
- **Patterns give views.** `match`/`is` bind views of the value: an enum's payload can't be changed in place,
  and keeping a binding past its value needs `.clone()`. Mutable trees are structs (`jv.Json` is one).
- **Variants:** `.Some(x)`, `.None`, `.Ok(x)` as expressions; `.Some(v)` in patterns.
- **Lengths:** `.len` on `str`, `[T]`; `.len()` on `Vec`, `Map`, `Bytes`.
- **Text:** no `+`; `"$a and ${b.c}"` interpolates, `$$` is a literal dollar; `s.push(t)`; a substring is
  `s[a..b].clone()` (never `s[a..]`); `s.byte(i)`; `s.starts_with`, `contains`, `find` (`u64`, failing `std.NotFound`; `thermite.find_from` is the `Option<u64>` form),
  `split`, `trim`, `replace`; `std.text.join(v, sep)`; bytes to text with `std.text.from_utf8_lossy(b)`.
- **Numbers:** no `as`: `.to_u64()`, `.to_i64()`, `.to_f64()`, `.to_u8()`. Arithmetic that overflows **traps and
  ends the process**: check before you add, subtract or index.
- **Errors:** `fails { thermite.Diag }` in the signature, `fail thermite.diag(code, message, fix)`, `?` to pass one
  on, `try { .. } catch { thermite.Diag { .. } => .. }`, `x ?? fallback` for a default (any failure, or `.None`).
- **Closures** only as an argument to a call (`v.sort_by(|a: T, b: T| -> Ordering { .. })`): not stored, and they
  can't use a service.
- **Capabilities:** a function that touches the machine says so: `needs { std.sys.Host }` (files, env, clock, stdio,
  processes, network) is what the host's commands use. Files: `std.sys.Fs.read_text(p)?`, `read(p)?`, `write(p,
  bytes)?`, `write_atomic(p, bytes)?`, `exists(p)?`, `make_dir_all(p)?`, `list(dir)?`, `remove(p)?`,
  `rename(a, b)?`, `remove_tree(p)?`, failing `std.sys.IoError`.
- **Reserved:** `namespace` can't name a field or a parameter.
- **Tests:** `test "what it shows" { assert .. }`, in `<module>_tests.blood` beside the module. A `?` in a test fails
  the test.

## This workspace

- `pkg/jv`: JSON as serde_json writes it (with `preserve_order`), byte for byte, and its errors. `jv.Json` is a
  struct: `kind`, and `items`/`keys` for arrays and objects. `jv.parse(text)?` (fails `jv.Bad`, whose
  `jv.Bad.text(b)` is serde_json's message), `jv.Json.write(v)` (`to_string`), `jv.Json.pretty(v)`
  (`to_string_pretty`), `jv.Json.canonical(v)`; `jv.Json.get(v, key)` (null when absent, like `v["key"]`),
  `jv.Json.field`, `has`, `at`, `dig`, `text` (`as_str().unwrap_or_default()`), `as_str`, `as_bool`, `as_u64`,
  `as_i64`, `as_f64`, `len`, `keys`, `items`; `jv.obj()`, `jv.arr()`, `jv.Json.set(mut v, key, value)` (in
  place, keeps the order), `jv.Json.push`, `jv.Json.remove`; `jv.s`, `jv.i`, `jv.u`, `jv.f`, `jv.b`, `jv.null`,
  `jv.list`, `jv.strs`; `jv.number(x)` for a VM's number; `jv.Json.eq` is serde_json's `==`.
- `thermite/`: namespace `thermite` in every file. `diag.blood`: `thermite.Diag` (`code`, `at`, `message`, `fix`,
  `extra`), `thermite.diag(..)`, `.at(..)`, `.with(key, value)`, `.json()`, `.text()`, `thermite.nearest`.
  `util.blood`: `hex`, `unhex`, `sha256_hex`, `hmac`, `digest`, `short`, `diff`, `top_level`, `tidy`, `join`,
  `parent`, `file_name`, `strip_prefix`, `cmp_str`. `config.blood`: `thermite.Machine`, `thermite.env(name)`,
  `thermite.now_ms()`. `cli.blood` parses and dispatches; `render.blood` has the human views; `embedded.blood` is
  generated (`node blood/scripts/embed.mjs`): `REFERENCE`, `PRELUDE`, `USAGE`, `embedded_plugins()`.
- **Compatibility.** Preserve key order in JSON, state, plans and lockfiles. Use `thermite.cmp_str` for byte ordering. Changing a digest can invalidate a saved plan.
- **Files under 1,500 lines**, split by what they do.
- **The seam** (`runtime/`, namespace `rt`) is the only way to run JavaScript: `rt.run(spec, script)`; the host also scans source for imports, plugin names and locations.

## Behavior checks

Use `node blood/semantics/run.mjs --blood blood/out/thermite` for plan behavior
and `node blood/concurrency/test.mjs blood/out/thermite` for actual request overlap,
lease renewal and restart. Run `./scripts/scenarios.sh` when the engine, a scenario
or its fake changes. Keep scratch on disk under `target/tmp` or `blood/out/tmp`.
