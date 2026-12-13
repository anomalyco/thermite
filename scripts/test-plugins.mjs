// node scripts/test-plugins.mjs --bin /absolute/path/to/thermite --provider cloudflare --shard 1/2
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { basename, dirname, isAbsolute, join } from "node:path"
import { parseArgs, promisify } from "node:util"
import { batches, inventory, root, select } from "./plugin-tests/inventory.mjs"

const { values: { bin, provider, shard } } = parseArgs({
  options: { bin: { type: "string" }, provider: { type: "string" }, shard: { type: "string" } },
})
assert(bin && isAbsolute(bin), "expected --bin /absolute/path/to/thermite")
const all = inventory(provider)
const selected = select(all, shard)
const local = new Set(["build", "command", "file", "random"])

function steps({ plugin, quick, update }) {
  const names = ["lock", "plan", "apply", "plan again", "refresh"]
  if (!quick) names.push("schema", "plan purity", "replace", "adopt", "drift")
  if (update) {
    names.push("edit", "plan the update", "apply the update", "plan after the update", "refresh after the update")
    if (!quick) names.push("schema after the update")
  }
  names.push("destroy")
  if (!quick) names.push("crash", "twice")
  if (!local.has(plugin) && plugin !== "http") names.push("secrets")
  return names
}

function verify(report, batch, folder) {
  const { plugin, quick } = batch[0]
  assert.equal(report.plugin, plugin)
  assert.equal(report.mode, local.has(plugin) ? "local" : "fake")
  assert.deepEqual(report.skipped, [])
  const checks = ["loads", "config", "driver"]
  if (!quick && existsSync(join(folder, "plan.js"))) checks.push("plan")
  checks.push("tests")
  assert.deepEqual(report.checks.map(c => c.check), checks)
  assert.deepEqual(report.checks.filter(c => c.ok !== true), [])
  assert.deepEqual(report.cases.map(c => c.case), batch.map(c => c.name))
  let passed = 0
  for (const [i, result] of report.cases.entries()) {
    if (result.ok === false) {
      console.error(`${plugin}/${result.case}:`, result.steps.filter(s => s.ok !== true))
      continue
    }
    assert.deepEqual(result.steps.filter(s => s.ok !== true), [])
    assert.equal(result.ok, true)
    assert.deepEqual(result.steps.map(s => s.step), steps(batch[i]), `${plugin}/${result.case}: incomplete lifecycle`)
    if (plugin === "file" && result.case === "files") {
      assert.match(result.steps.find(s => s.step === "adopt").detail, /1 of them applied and finished/)
    }
    passed++
  }
  assert.equal(report.ok, passed === batch.length)
  return passed
}

const execute = promisify(execFile)
// Let the supervisor reap its worker before removing the directory both are using.
let active
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    process.exitCode = signal === "SIGTERM" ? 143 : 130
    active?.kill(signal)
  })
}

async function run(batch) {
  const { plugin, quick } = batch[0]
  const source = join(root, "plugins", plugin)
  const tests = join(source, "tests")
  const names = new Set(batch.map(c => c.name))
  // --only matches substrings. Give the worker just these programs, keeping fake.js and assets like AWS's tests/fn.
  const scratch = mkdtempSync(join(root, "target", "plugin-tests-"))
  try {
    const folder = join(scratch, "plugins", plugin)
    cpSync(source, folder, {
      recursive: true,
      filter(path) {
        const file = basename(path)
        if (dirname(path) !== tests || file === "fake.js" || !file.endsWith(".js")) return true
        return names.has(file.replace(/(?:\.update)?\.js$/, ""))
      },
    })
    const args = ["plugin", "test", folder, "--json"]
    if (quick) args.push("--quick")
    const result = execute(bin, args, {
      cwd: scratch,
      env: { PATH: process.env.PATH, HOME: scratch, TMPDIR: scratch },
      timeout: 20 * 60_000,
      maxBuffer: 16 * 1024 * 1024,
    })
    active = result.child
    // A failed case sets exit 1 for its entire batch. Still check its siblings.
    const { stdout, code = 0 } = await result.catch(error => {
      if (error.code !== 1 || !error.stdout || error.killed) throw error
      return error
    })
    const passed = verify(JSON.parse(stdout), batch, folder)
    assert.equal(code, passed === batch.length ? 0 : 1)
    return passed
  } finally {
    active = undefined
    rmSync(scratch, { recursive: true, force: true })
  }
}

mkdirSync(join(root, "target"), { recursive: true })
console.log(`${provider} ${shard}: ${selected.length}/${all.length} cases`)
let passed = 0
for (const batch of batches(selected)) {
  const { plugin, quick } = batch[0]
  console.log(`${plugin} (${quick ? "quick" : "full"}): ${batch.map(c => c.name).join(", ")}`)
  try {
    passed += await run(batch)
  } catch (error) {
    console.error(error.stdout ? `${error.message}\n${error.stdout}` : error)
    if (process.exitCode) break
  }
}
console.log(`${provider} ${shard}: ${passed}/${selected.length} cases passed`)
if (passed !== selected.length && !process.exitCode) process.exitCode = 1
