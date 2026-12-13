import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import cases, { seed } from "./cases.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const { values } = parseArgs({ options: {
  blood: { type: "string", default: join(here, "../out/thermite") },
  only: { type: "string" },
  verbose: { type: "boolean" },
} })
const binary = resolve(values.blood)
const selected = cases.filter(c => values.only === undefined || c.name === values.only)
if (!selected.length) throw new Error(`unknown case: ${values.only}`)

const scratch = resolve(process.env.THERMITE_SCRATCH || join(here, "../out/tmp"))
mkdirSync(scratch, { recursive: true })
const cwd = mkdtempSync(join(scratch, "semantics-"))
const program = join(cwd, "thermite.js")

function cli(args, input = "") {
  const result = spawnSync(binary, args, {
    cwd, input, encoding: "utf8", timeout: 30000,
    env: { HOME: cwd, TMPDIR: scratch, PATH: process.env.PATH },
  })
  if (result.error) throw result.error
  if (result.signal) throw new Error(`${binary}: ${result.signal}`)
  return result
}

function setup(args, input) {
  const r = cli(args, input)
  if (r.status) throw new Error(`${args.join(" ")}: ${r.stderr}${r.stdout}`)
  return r.stdout
}

function fixture() {
  cpSync(join(here, "edge"), join(cwd, "edge"), { recursive: true })
  writeFileSync(program, seed + "return {}\n")
  setup(["lock"])
  setup(["stage", "new", "dev"])
  let serial
  if (selected.some(c => c.stage === "seeded")) {
    setup(["stage", "new", "seeded"])
    const events = setup(["apply", "--stage", "seeded", "--json"])
    const result = JSON.parse(events.trim().split("\n").at(-1))
    assert.equal(result.outcome, "converged")
    assert.deepEqual(result.applied, [{ key: "edge.Service:api", actions: ["create"] }])
    assert.ok(Number.isInteger(result.serial) && result.serial > 0)
    serial = result.serial
  }
  const { fingerprint } = JSON.parse(setup(["secret", "set", "demo"], randomUUID() + "\n"))
  assert.match(fingerprint, /^fp:[0-9a-f]+$/)
  return { fingerprint, serial }
}

let failed = 0
try {
  const context = fixture()
  for (const c of selected) {
    writeFileSync(program, c.source)
    try {
      const { status, stdout, stderr } = cli(["plan", "--stage", c.stage, "--json"])
      if (values.verbose) console.log(c.source, stdout)
      if (stderr) throw new Error(`plan exited ${status}: ${stderr}`)
      c.check({ status, plan: JSON.parse(stdout) }, context)
      console.log(`ok ${c.name}`)
    } catch (e) {
      failed++
      console.error(`FAIL ${c.name}: ${e.message}`)
    }
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
console.log(`${selected.length - failed}/${selected.length} passed, ${failed} failed`)
if (failed) process.exitCode = 1
