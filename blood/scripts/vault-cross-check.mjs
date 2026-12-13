#!/usr/bin/env node
// node blood/scripts/vault-cross-check.mjs [path/to/thermite]
// Recreate the fixed test store via the CLI, then read it through plan and apply.
// The committed vectors are independent expectations; never refresh them from this run.
import { deepStrictEqual, strictEqual } from "node:assert"
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"

const blood = fileURLToPath(new URL("../", import.meta.url))
const bin = resolve(process.argv[2] ?? process.env.THERMITE_BIN ?? join(blood, "out/thermite"))
const fixture = join(blood, "thermite/testdata/vault/fixed")
const json = (path) => JSON.parse(readFileSync(path, "utf8"))
const values = json(fixture + ".values.json")
const dir = mkdtempSync(join(tmpdir(), "thermite-vault-"))
const run = (args, input) => execFileSync(bin, args, {
  cwd: dir, input, encoding: "utf8", env: { ...process.env, CI: "1" },
})

try {
  run(["init"])
  copyFileSync(fixture + ".key", join(dir, ".thermite/key"))
  let program = 'const command = thermite.plugin("thermite:command", {})\n'
  for (const [name, { value, fingerprint }] of Object.entries(values)) {
    const result = run(["secret", "set", name, "--json"], Buffer.from(value, "hex"))
    strictEqual(JSON.parse(result).fingerprint, fingerprint, `secret set: ${name}`)
    // stdin can carry the binary vector's NUL byte; an environment variable cannot.
    program += `command.Command("show-${name}", { run: ["sh", "-c", "cat > out-${name}.bin"], stdin: thermite.secret("${name}") })\n`
  }
  deepStrictEqual(json(join(dir, ".thermite/secrets.json")), json(fixture + ".secrets.json"))
  writeFileSync(join(dir, "thermite.js"), program + "return {}\n")
  run(["lock"])
  const pins = JSON.parse(run(["plan", "--stage", "dev", "--json"])).pins.secrets
  for (const [name, { fingerprint }] of Object.entries(values)) {
    strictEqual(pins["local:" + name]?.pin?.fingerprint, fingerprint, `plan: ${name}`)
  }
  run(["apply", "--stage", "dev", "--json"])
  for (const [name, { value }] of Object.entries(values)) {
    strictEqual(readFileSync(join(dir, `out-${name}.bin`)).toString("hex"), value, `apply: ${name}`)
  }
  console.log(`${Object.keys(values).length} vault vectors matched: sealed store, fingerprints and command input`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
