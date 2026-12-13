# Worker report: vault (secrets in the host)

Branch `blood-vault`. Rust: `crates/thermite-engine/src/secrets.rs` and `handles.rs`.

## What is ported

- **`chacha.blood`**: ChaCha20, Poly1305 and the AEAD (RFC 8439), pure Blood, copied from Blood 0.0.2's `pkg/tls`
  (MIT) with the items renamed (`thermite.chacha20_poly1305_seal/open`, `chacha20_block`, `chacha20_xor`,
  `poly1305_mac`, `thermite.ChachaBadTag`; private `thermite_cc_*`). The three helpers it used from `bytes.blood` and
  `ct.blood` are copied beside it. Source and licence are named at the top.
- **`vault.blood`**: Rust's `Vault` as `thermite.Vault`: `new`, `seal`, `open`, `fingerprint`, `put`, `declare`, `rename`,
  `set_pin`, `fingerprint_of`, `pin_of`, `knows`, `has_value`, `value` (Rust's `with_value`: Blood can't hold the closure, so
  it returns a copy), `next_sealed`; `thermite.random(n)`; `thermite.VaultError` (`Key`, `Random`) with `.text()` as
  thiserror prints it. Also what `thermite secret set` and the key file need: `parse_project_key`, `format_project_key`,
  `new_project_key`, `local_secrets_parse`, `local_secrets_text`, `secret_set`.
- **`handles.blood`**: Rust's `Handles` as `thermite.Handles` (which owns its vault; Rust shares an `Arc<Vault>`):
  `new`, `token`, `parts`, `to_driver`, `from_driver`, `split`, `seal`; and the layer over them: the service
  `thermite.HandleStore`, its stateful layer `thermite.HandleStoreMem()` and `thermite.DriverSecrets` (`rt.Secrets` over
  the store).
- Not ported: Rust's `SecretBytes` zero-on-drop (a Blood `Vec<u8>` isn't wiped when it goes; the sealing key array is
  wiped after each seal/open, which is all Blood lets a caller do), and `Vault`'s Mutex (a store is one `Mutex` in the
  layer). `secret set` itself is not wired (the project session owns opening a project).

## How it was verified

- **Unit tests**, all of Rust's ported: `a_sealed_value_opens_under_its_key_and_under_no_other`,
  `a_fingerprint_is_keyed_and_says_nothing_else`, and handles.rs's five (token crosses in and out, reveal, JSON-string
  escaping with the token inside a JSON body, sealed values become handles, a forged token), plus the layer, the `$join`
  forms, numbering, and the RFC 8439 vectors and some of Wycheproof's (`chacha_tests.blood`).
- **Values the Rust host sealed open here and seal here to the same text.** `thermite/testdata/vault/` has two projects
  made with the Rust binary (`thermite init`, then `printf <value> | thermite secret set <name>` for ten values: empty,
  one with a quote, backslash and tab, all 256 bytes, 203 bytes, non-ASCII text, an embedded newline, exactly 64 and 129
  bytes): `<project>.key`, `<project>.secrets.json`, `<project>.values.json` (each value and the fingerprint Rust
  printed). `fixed` has the key of 32 bytes of 0x01 (the key of Rust's unit tests), `random` one Rust made. Every
  value opens, re-seals to the identical text (sealing is deterministic), fingerprints to the one Rust printed, and
  `local_secrets_text(local_secrets_parse(file))` is the file byte for byte. A store rebuilt with `secret_set` in reverse
  order is the same file. A value of one project doesn't open under the other's key.
- **Rust opens what Blood seals.** `node blood/scripts/vault-cross-check.mjs --rust <thermite>`: a Blood test
  (`THERMITE_VAULT_OUT` set) writes a key made by `thermite.new_project_key()` and a local store sealed by Blood (six values,
  one 255 non-text bytes, one empty) into a project the Rust binary `init`ed; the script writes a program that gives each
  value to a `thermite:command` through `thermite.secret(name)`, and the Rust binary `lock`s, `plan`s and `apply`s it. Every
  fingerprint the plan pins is the one Blood computed and every byte the command received is the byte Blood sealed:
  `the Rust host reads what the Blood host sealed`, exit 0.
- **Parity** (`blood/parity/cases/vault.json`, goldens recorded from the Rust binary): 12 cases of `secret set` (plain,
  `--json`, trailing newlines stripped, inner newlines kept, empty, non-ASCII and quotes, a long value, adding to and
  replacing in an existing store, the same value again, outside a project, without a name). In the tree they are 1/12
  the same, as `thermite.cmd_secret_set` is still the stub in `stubs_project.blood`. With that stub replaced
  (temporarily, never committed) by the 15 lines below, which use only what vault.blood exports, **12/12 were the same**:
  stdout, stderr, exit code and `.thermite/secrets.json` byte for byte.

  ```blood
  fn thermite.cmd_secret_set(dir: str, name: str, value: Vec<u8>, m: thermite.Machine) -> jv.Json needs { std.sys.Host } fails { thermite.Diag } {
      // root = the nearest ancestor with thermite.lock (usable_project's checks belong to the project session)
      let keytext: str = std.sys.Fs.read_text("$root/.thermite/key") ?? ""           // or create it: thermite.new_project_key()
      let key: Vec<u8> = thermite.parse_project_key(keytext) ?? []                    // E_STATE_KEY when None
      let vault = thermite.Vault.new(key)
      let secrets: Map<str, str> = thermite.local_secrets_parse(std.sys.Fs.read_text("$root/.thermite/secrets.json") ?? "")
      let out: jv.Json = thermite.secret_set(vault, mut secrets, name, value)
      // write thermite.local_secrets_text(secrets) as .thermite/secrets.json (temp file + rename, as Store::write)
      out
  }
  ```

## Files

`blood/thermite/chacha.blood` (377 lines), `chacha_tests.blood`, `vault.blood` (253), `vault_tests.blood`, `handles.blood`
(381), `handles_tests.blood`; `blood/thermite/testdata/vault/*` (fixtures); `blood/scripts/vault-cross-check.mjs`;
`blood/parity/cases/vault.json`, `blood/parity/fixtures/vault.json`, `vault-store.json`, `blood/parity/golden/vault/*`;
`BLOOD-FINDINGS.md` section 9. Nothing outside these was edited.

## Final output of the checks

```
blood check:  ok: 346 definitions checked
blood test:   ok passed=36 failed=0
blood build thermite.main -o out/thermite: ok
parity.mjs --rust ... (all): 18/31 cases the same: cli 15/15, reference 2/2, project 0/2 (not mine), vault 1/12
parity.mjs --only vault with cmd_secret_set wired as above (not committed): 12/12
vault-cross-check.mjs: the Rust host reads what the Blood host sealed
```

## Blood findings added

- **9**: a layer can't be declared with parameters (extends 7), so the store has a `start(key, seed)` op.
- CONTRIBUTING.md says `str.find` returns `Option<u64>`; in 0.0.2 it fails `std.NotFound` (`blood guide std` has it right:
  `.find(n)!`). Not a Blood bug, so not a finding; CONTRIBUTING.md (not my file) should say `fails NotFound`.

## What other modules call

```blood
// the key and the vault (store.rs's key(), engine.rs's open)
thermite.parse_project_key(content: str) -> Option<Vec<u8>>        // None: E_STATE_KEY "it is not a project key..."
thermite.format_project_key(key: [u8]) -> str                       // what a new key file holds, no newline
thermite.new_project_key() -> Vec<u8> needs { std.sys.Random } fails { thermite.VaultError }
thermite.random(n: u64) -> Vec<u8> needs { std.sys.Random } fails { thermite.VaultError }   // the run's handle tag: random(16)
thermite.Vault.new(key: [u8]) -> thermite.Vault                     // requires key.len == 32 (a trap otherwise)
thermite.Vault.seal(v: thermite.Vault, bytes: [u8]) -> str
thermite.Vault.open(v: thermite.Vault, sealed: str) -> Vec<u8> fails { thermite.VaultError }   // .text() is Rust's message
thermite.Vault.fingerprint(v, bytes: [u8]) -> str
thermite.Vault.put(mut v, id: str, bytes: [u8], pin: jv.Json) -> str          // returns the fingerprint
thermite.Vault.declare(mut v, id: str, fingerprint: Option<str>, pin: jv.Json)
thermite.Vault.rename(mut v, from: str, to: str)
thermite.Vault.set_pin(mut v, id: str, pin: jv.Json)
thermite.Vault.fingerprint_of(v, id: str) -> Option<str>
thermite.Vault.pin_of(v, id: str) -> Option<jv.Json>
thermite.Vault.knows(v, id: str) -> bool
thermite.Vault.has_value(v, id: str) -> bool
thermite.Vault.value(v, id: str) -> Option<Vec<u8>>                 // Rust's with_value: a copy
thermite.Vault.next_sealed(mut v) -> str
// the local secret store and secret set
thermite.local_secrets_parse(text: str) -> Map<str, str>
thermite.local_secrets_text(secrets: Map<str, str>) -> str          // what Store::save_local_secrets writes
thermite.secret_set(v, mut secrets: Map<str, str>, name: str, value: [u8]) -> jv.Json   // the line the command prints
// one run's handles, shared by the engine and the drivers (use the layer, not Handles directly, once more than one
// place needs them):
provide { thermite.HandleStoreMem, thermite.DriverSecrets } {
    thermite.HandleStore.start(key: Vec<u8>, seed: Vec<u8>)         // once; seed: random(16)
    thermite.HandleStore.token / to_driver / from_driver / put / declare / rename / set_pin / fingerprint_of / pin_of /
        knows / has_value / value / next_sealed / fingerprint / seal / open   // the Vault and Handles functions above, as ops
    rt.run(spec, script)                                            // rt.Secrets is thermite.DriverSecrets
}
thermite.Handles.*   // the pure forms: new(move vault, seed), token(mut h, id, layers), parts, to_driver(mut h, v), from_driver(h, v), split, seal
```

Rust's `Vault::declare`/`rename`/... are ops of `HandleStore` with the same names and arguments. `Vault.value` copies the bytes
out, so a caller that holds them should not keep them longer than it needs to.

## For the merge

- **No temporary stub of mine to drop.** Wire `thermite.cmd_secret_set` in `stubs_project.blood` (delete that line) in
  the project/store session's file, using the snippet above, then run `parity.mjs --only vault --write-passing`: the 12
  vault cases should be `same`. `passing.txt` is not updated here, as they are not the same until then.
- `handles.blood` has private copies of `as_secret`, `json_layers` and `secret_in_json` named `thermite_handles_secret`,
  `thermite_handles_layers`, `thermite_handles_marker` (value.rs isn't ported yet); once `value.blood` has them, replace
  these three small functions with its.
- `handles_tests.blood` and `vault_tests.blood` read fixtures from `thermite/testdata/vault` relative to `blood/`, where
  `blood test` runs (with a fallback to `blood/thermite/testdata/vault`).
- PARITY.md's row for `secrets.rs`/`handles.rs` (in progress) is not updated here (not my file).
