# Vendored: psychoscript's Blood runtime

Source: anomalyco/psychoscript, PR #386 (branch `feat/blood-runtime`), folder `blood/psychoscript`.
Source commit: @COMMIT@

`blood/scripts/vendor-psychoscript.sh <rev>` vendors it again from a psychoscript checkout, with `pkg/regex`.

Left out: the tests (`src/tests_*.blood`), as pkg/tls leaves its out, but for `src/tests_thermite_host.blood`:
`src/main.blood`'s `--fuzz` mode calls its `tth_gen_hostile_js`, so the package doesn't load without it.

Patched for Blood’s current host services and ZIP package. The ZIP binding uses the shared
container reader, writer and inflate path, retaining PsychoScript’s byte-stable fixed-Huffman producer.
See `blood/scripts/vendor/psychoscript.patch`.

Thermite runs it through `src/api.blood`'s native `ps.run` (a driver, with psychoscript-std over `std.sys`)
and `ps.run_pure` (a pass, plan(), a fake): blood/runtime/ps_backend.blood.
