# Maintaining the Blood host

## Local edit loop

From the repository root, Python 3.11+, [the pinned Blood toolchain](../CONTRIBUTING.md):

```sh
source blood/scripts/toolchain.sh
python3 blood/maintainability/check.py blood/thermite/timeouts.blood
python3 blood/maintainability/check.py
python3 blood/maintainability/check.py -k 'a duration is written'
```

Use a file path for quick feedback. Omit the path to check callers and
the full workspace. `-k` runs filtered tests only after a successful check.
Set `BLOOD` or put the compiler on PATH; the fallback is `~/.local/blood/blood`.
Use `BLOOD_STD_STORE` to override the matching standard store.

The checker prints JSON lines. Exit 0 means success, 1 means a failed check
or test, 2 means invalid setup or input. Diagnostics keep the original code,
span, notes and compiler fix alongside a focused suggestion. The checker
never rewrites sources.

## Inventory and feedback measurements

```sh
mkdir -p target ~/.cache
python3 blood/maintainability/inventory.py
flock ~/.cache/thermite-retire.lock python3 blood/maintainability/compare.py > target/feedback.json
```

The inventory groups first-party host, runtime and jv files. It counts
nonblank lines except whole-line `//` comments, and UTF-8 bytes including
indentation but excluding newlines. It skips dedicated and trailing tests,
package files, generated embeds and templates, and the plugin dumper.
Vendored packages are counted separately, including manifests and comments.

The feedback probe edits only an archive of HEAD on disk. It records warmed
workspace checks and a filtered duration test after five edits, diagnostics
for five intentional changes, then five file-scoped checks. It also verifies
the checker’s locations and hints on invalid source. Source substitutions
depend on the expressions in `timeouts.blood` and `model.blood`.

[Historical measurements and reproduction](HISTORY.md).
