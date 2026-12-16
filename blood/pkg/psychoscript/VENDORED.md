# Vendored: psychoscript's Blood runtime

Source: anomalyco/psychoscript, PR #386 (branch `feat/blood-runtime`), folder `blood/psychoscript`.
Source commit: b0457eb710dd5cb78836fdbbce3c3bd837646437

`blood/scripts/vendor-psychoscript.sh <rev>` vendors it again from a psychoscript checkout, with `pkg/regex`.

Left out: the tests (`src/tests_*.blood`).

Patched for Blood’s current host services and ZIP package. The ZIP binding uses the shared
container reader, writer and inflate path, retaining PsychoScript’s byte-stable fixed-Huffman producer.
See `blood/scripts/vendor/psychoscript.patch`.

Thermite runs it through `src/api.blood`'s native `ps.run` (a driver, with psychoscript-std over `std.sys`)
and `ps.run_pure` (a pass, plan(), a fake): blood/runtime/ps_backend.blood.
