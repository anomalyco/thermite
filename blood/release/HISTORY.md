# Historical measurements: release

These figures predate the single-host workflow. “Legacy” identifies the retired host.
To inspect or reproduce the original comparisons, use a separate clean checkout:
`git checkout --detach b0138cf6fc35df42416e8f96bcf27006b960d335`, then follow
`blood/release/README.md` there. The measured source revisions are recorded below;
the checkout contains the harnesses and their original toolchain instructions.

## Measurements

Source `53dfaa88`, Ryzen 9 9900X Linux VM (24 logical CPUs), Blood 0.0.2 (#cafc379c),
Clang/LLD 22.1.8, glibc 2.43, binutils 2.46.1, hyperfine 1.20.0.
Medians in ms, gzip -n9, shared machine. Stock Blood targets x86-64-v3; the static
build uses x86-64. Both dynamic binaries use `/lib64/ld-linux-x86-64.so.2`.

| Release | Bytes | gzip bytes | --help | reference | ELF dependencies |
|---|---:|---:|---:|---:|---|
| Legacy | 19,317,384 | 7,653,416 | 1.313 | 2.229 | libgcc_s, libm, libc (GLIBC_2.39) |
| Blood stock | 10,008,240 | 4,733,243 | 0.638 | 1.006 | libm, libc, ld-linux (GLIBC_2.38) |
| Legacy static PIE | 20,742,488 | 8,320,328 | 0.828 | 1.308 | none |
| Blood static PIE | 11,003,960 | 5,213,119 | 0.484 | 0.724 | none |

These are one four-way run. Load varied: the earlier three-way run measured 0.424/0.475 ms
for static Blood. Static legacy passed the reference check and hello plan, but reproduced the
same systemd NSS crash on `thermite lock` with a plugin at `http://localhost:1/test.tgz`
(`strace -f -e openat`); the dynamic legacy build is the correctness baseline.

Static Blood SHA-256: `25ed4416eab1597937736280fd96aae07163046b4ac2e71dd989f1905b1773f0`.
An independent source copy in a different path with an empty project store and two warm
rebuilds matched byte for byte. Wall times inside the build lock, including strip and smoke
check: 54.061 s fresh and 0.350/0.329 s warm (compiler only: 54.008 and 0.297/0.273 s).
Static Legacy with an empty target directory took 103.801 s and a no-change build 0.108 s.
Both used installed toolchains and local dependencies; Blood had its prebuilt std-store,
the other build ran offline at -j8. These are different build systems and parallelism,
not equal CPU budgets. The legacy build reuses the final artifact; Blood relinks to a fresh path.

The isolated hello lifecycle passed (lock, create stage, plan, apply, check greeting, destroy,
check removal), as did 268/268 parity cases without tapes: 15 CLI, 2 reference, 101 project,
150 fetch. These tests cover loopback HTTP, not external DNS or public TLS.
