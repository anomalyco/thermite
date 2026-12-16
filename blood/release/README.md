# Thermite, Linux x86-64

From the checkout root, with [Blood 0.0.4 and its matching std-store](../CONTRIBUTING.md),
Clang, LLD, glibc development files **including the static archives**, Bash and GNU binutils:

```sh
source blood/scripts/toolchain.sh
out=$PWD/blood/release/target
mkdir -p "$out" "$HOME/.cache"
export TMPDIR="$out"
lock=$HOME/.cache/thermite-retire.lock
flock "$lock" blood/release/build.sh
"$out/thermite" --help
```

Copy just `blood/release/target/thermite`. `build.sh` checks the ELF, runs the embedded reference
against the source document and prints SHA-256. Keep `blood/.blood` for incremental builds.
To check repeatability, save the first output and `cmp` against another build in a fresh checkout
of the same revision with the same toolchain. Don't expect the digest to survive changing
the compiler, std-store, linker or system archives.

Blood's ordinary `build` is already optimized. It does section GC, safe identical-code folding
with LLD, relative relocation packing and symbol stripping. `BLOOD_DIRECT_LD=0` routes the final
link through the `BLOOD_CC` driver, which adds `-static-pie` only to Blood 0.0.4's response-file
link. The package manifest doesn't accept this linker flag. `BLOOD_CPU=x86-64` targets the baseline
ISA instead of the compiler's default x86-64-v3. Arithmetic traps, bounds checks, crypto
dispatch and runtime limits stay enabled.
A static PIE can have a dynamic section for its own relocations; check for `PT_INTERP` and
`DT_NEEDED`, not just the existence of that section.

## Compare static and dynamic Blood builds

Also requires Bubblewrap with user namespaces, `file`, gzip and hyperfine.
After the static build above, from the same source revision:

```sh
(cd blood && flock "$lock" blood build tmcli.main -o "$out/dynamic")
blood/release/compare.sh "$out/dynamic"
```

This compares stripped size, gzip size, ELF dependencies, help and embedded
reference bytes, then runs the static CLI through the hello example in an
otherwise empty filesystem. The example must create a greeting and remove
it on destroy. Only after these checks does hyperfine time `--help` and
`reference` (10 warmups, 100 runs, no shell), writing JSON into
`blood/release/target/`. For execution benchmarks use [bench](../bench/).

## Distribution limits

* This is a glibc build. Local state and embedded plugins don't need a system installation.
  For host lookups `resolver.c` selects glibc's built-in `files dns` once at startup:
  supply `/etc/hosts` and `/etc/resolv.conf`. **This overrides the hosts line of nsswitch.conf**.
  Names that require mDNS, custom NSS modules or split DNS need a resolver that handles
  them, or the dynamic build. Without this change a static PIE still loaded
  `libnss_mymachines.so.2`, a second libc, and `libnss_resolve.so.2`, crashing on
  localhost redirects here. `strace -e openat` confirmed no shared objects were opened
  for the same lookup after the change. HTTPS needs a system CA bundle (`/etc/ssl/certs/ca-certificates.crt`,
  `/etc/pki/tls/certs/ca-bundle.crt`, `/etc/ssl/ca-bundle.pem` or `/etc/ssl/cert.pem`).
  Programs that invoke commands need those executables. Supply writable project storage.
* Test on each supported kernel, architecture and distribution, including DNS, HTTPS and
  process execution. Account for glibc redistribution/relinking obligations and ship notices
  for the embedded dependencies. No other target or installer is produced here.

[Historical measurements and reproduction](HISTORY.md).
