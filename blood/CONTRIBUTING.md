# Working on the Blood host

[PLAN.md](PLAN.md) maps the host modules. Run commands from the repository root unless noted.

## Toolchain

Use the compiler and standard library from `blood/vendor.lock.json`'s Blood revision,
not the v0.0.4 release binary alone. That release is the bootstrap seed. The pinned
source includes the subsequent fix for K2 signing service bundles (`91bde1297`).

With a checkout containing the pinned commit and the official Linux x86-64 or macOS
ARM64 v0.0.4 archive, install from the Thermite repository root:

```sh
export BLOOD_REPO=/path/to/blood
bash blood/scripts/ci-install.sh /path/to/blood-0.0.4-linux-x86_64.tar.gz
export PATH="$PWD/target/toolchains/$(node -p 'require("./blood/vendor.lock.json").blood.commit'):$PATH"
blood --version
```

The installer checks the seed archive, builds the compiler, seals its matching
`std-store` under `target/toolchains/`, and restores six pinned library packages.
It leaves other Blood installations alone. Without local inputs the installer needs
the source commit and seed release to be available from public upstream.

- From `blood/`: `blood check`, `blood test` (or `blood test -k <text>` for focused tests).
- `./scripts/build.sh` builds `blood/out/thermite`. `./scripts/check.sh` runs local checks.
- `node blood/scripts/vendor.mjs --check` verifies pins offline. `--verify` reproduces
  them from the Blood and PsychoScript source checkouts.
- `blood/scripts/vendor/blood.patch` drops HTTP test dependencies, avoids duplicate
  User-Agent headers, exposes the shared PAX record reader, and preserves Unix modes in
  ZIP files. `psychoscript.patch` adapts host services, regex test selection and ZIP.
  Retire those changes when equivalent revisions are available upstream.

## Library first

Implement operations on the [library](LIBRARY.md) before exposing commands.
Return values and structured diagnostics. Deliver progress through `thermite.Events`.
Keep argument parsing, terminal I/O, confirmation, signal supervision and exit
codes in `tmcli/`. Exercise new workflows from `embedding/` without depending on
the executable or parsing its output.

## Writing Blood

See `blood guide` for syntax and `blood guide std` for library APIs.

- **Visibility:** bare items (without `priv`) are public across packages in Blood. Mark every
  non-API declaration `priv` (and prefix helpers by module to avoid package-wide collisions);
  mark public library API items `pub`.
- **Ownership:** a parameter is a read borrow; returning or storing one needs `.clone()` (or a `move` parameter).
  `let` is mutable; `mut` is written on the parameter and at the call: `f(mut x)`.
  `@derive(Copy)` types copy for free; everything else needs explicit ownership transfer.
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
  `thermite.now_ms()`. `tmcli/cli.blood` parses and dispatches; `tmcli/render.blood` has the human views; `embedded.blood` is
  generated (`node blood/scripts/embed.mjs`): `REFERENCE`, `PRELUDE`, `embedded_plugins()`. The same script generates `tmcli/usage.blood`.
- **Compatibility.** Preserve key order in JSON, state, plans and lockfiles. Use `thermite.cmp_str` for byte ordering. Changing a digest can invalidate a saved plan.
- **Files under 1,500 lines**, split by what they do.
- **The seam** (`runtime/`, namespace `rt`) is the only way to run JavaScript: `rt.run(spec, script)`; the host also scans source for imports, plugin names and locations.

## Behavior checks

Use `node blood/semantics/run.mjs --blood blood/out/thermite` for plan behavior
and `node blood/concurrency/test.mjs blood/out/thermite` for actual request overlap,
lease renewal and restart. Run `./scripts/scenarios.sh` when the engine, a scenario
or its fake changes. Keep scratch on disk under `target/tmp` or `blood/out/tmp`.
