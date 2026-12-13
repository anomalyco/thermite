// Measure end-to-end S3 body bytes, not just the size of the live stage.
// THERMITE_BIN=/absolute/path/to/thermite node blood/bench/storage.mjs
import assert from "node:assert/strict"
import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { fixture, dev } from "../acceptance/backend-fake.mjs"

const bytes = Number(process.env.BENCH_BYTES ?? 524288)
const delay = Number(process.env.BENCH_DELAY ?? 0)
const updates = Number(process.env.BENCH_UPDATES ?? 2)
const siblings = Number(process.env.BENCH_SIBLINGS ?? 0)
for (const n of [bytes, delay, updates, siblings]) assert.ok(Number.isSafeInteger(n) && n >= 0)
assert.equal(bytes % 16, 0)

const program = n => `const files = thermite.plugin("thermite:file", {})
const code = "/*" + "0123456789abcdef".repeat(${bytes / 16}) + "*/export default {fetch(){return new Response('hi')}}"
files.File("one", {path: "out/one.js", content: code})
files.File("two", {path: "out/two.js", content: code})
files.File("small", {path: "out/rev", content: "${n}"})
return { revision: "${n}" }
`

for (const local of [true, false]) {
  const cleanup = []
  try {
    const { fake, checkout } = await fixture({ after: fn => cleanup.push(fn) }, local)
    const a = checkout()
    await a.init()
    if (!local) {
      await a.cmd("stage", "new", "dev")
      for (let i = 0; i < siblings; i++) await a.cmd("stage", "new", `test${i}`)
      fake.delay = delay
    }
    a.write("thermite.js", program(0))
    await a.cmd("lock")

    async function measure(label, client, ...args) {
      const mark = fake.calls.length
      const start = performance.now()
      const result = await client.cmd(...args, ...dev)
      const ms = Math.round(performance.now() - start)
      const calls = fake.calls.slice(mark).filter(c => c.service === "s3")
      const writes = calls.filter(c => c.method === "PUT")
      const dir = join(client.cwd, ".thermite")
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(f => f.isFile() && !f.parentPath.includes("/packs/"))
      console.log(JSON.stringify({
        local, label, ms, bytes, delay: local ? 0 : delay, siblings: local ? 0 : siblings,
        requests: calls.length, puts: writes.length,
        sent: writes.reduce((n, c) => n + c.body.length, 0),
        received: calls.reduce((n, c) => n + c.responseBytes, 0),
        localBytes: files.reduce((n, f) => n + statSync(join(f.parentPath, f.name)).size, 0),
        serial: result.serial,
      }))
      return result
    }

    const plan = await measure("plan", a, "plan")
    await measure("initial", a, "apply", "--plan", plan.plan)
    for (let i = 1; i <= updates; i++) {
      a.write("thermite.js", program(i))
      const result = await measure(`change${i}`, a, "apply")
      assert.deepEqual(result.applied.map(r => r.key), ["file.File:small"])
    }
    assert.deepEqual((await measure("noop", a, "apply")).applied, [])
    const warm = await measure("status", a, "status")
    assert.equal(warm.outputs.revision, String(updates))
    if (!local) {
      assert.deepEqual(await measure("cold-status", checkout(a), "status"), warm)
      assert.deepEqual((await measure("cold-plan", checkout(a), "plan")).changes, [])
    }
  } finally {
    for (const fn of cleanup.reverse()) await fn()
  }
}
