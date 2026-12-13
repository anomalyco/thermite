// node blood/workers/scheduler-test.mjs blood/out/thermite
// A real process.exec child holds its response open until a second apply has
// challenged the original lock past its first expiry. No cloud or runtime tape.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { resolve } from "node:path"
import { test } from "node:test"

const bin = resolve(process.argv[2])
const scratch = resolve(import.meta.dirname, "../out/tmp")
const lease = 900

test("process.exec holds its lease against another apply", { timeout: 20000 }, async t => {
  mkdirSync(scratch, { recursive: true })
  const cwd = mkdtempSync(`${scratch}/command-`)
  const active = new Set()
  const calls = []
  const api = createServer((_req, res) => {
    calls.push(res)
    if (calls.length > 1) res.end("duplicate")
  })
  t.after(async () => {
    api.close()
    api.closeAllConnections()
    for (const child of active) child.kill("SIGKILL")
    await Promise.allSettled(Array.from(active, child => once(child, "close")))
    rmSync(cwd, { recursive: true, force: true })
  })
  api.listen(0, "127.0.0.1")
  await once(api, "listening")
  const uri = `http://127.0.0.1:${api.address().port}/hold`
  const argv = [process.execPath, "-e", `require("node:http").get("${uri}", res => res.pipe(process.stdout))`]
  writeFileSync(`${cwd}/thermite.js`, `const p = thermite.plugin("thermite:command", {})
p.Command("held", {run: ${JSON.stringify(argv)}})
`)

  function run(...args) {
    const child = spawn(bin, [...args, "--json"], {
      cwd, env: { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, THERMITE_LOCK_LEASE_MS: String(lease) },
      stdio: ["ignore", "pipe", "pipe"], timeout: 15000, killSignal: "SIGKILL",
    })
    active.add(child)
    let stdout = "", stderr = ""
    child.stdout.on("data", data => { stdout += data })
    child.stderr.on("data", data => { stderr += data })
    return once(child, "close").then(([code]) => {
      active.delete(child)
      return { code, stdout, stderr }
    })
  }

  for (const args of [["lock"], ["stage", "new", "dev"]]) {
    const result = await run(...args)
    assert.equal(result.code, 0, JSON.stringify(result))
  }
  const apply = () => run("apply", "--stage", "dev")
  const dir = `${cwd}/.thermite/state/_root`
  const stateFile = `${dir}/dev.json`
  const before = JSON.parse(readFileSync(stateFile))
  const owner = apply()
  const ended = owner.then(result => assert.fail(`owner exited while blocked: ${JSON.stringify(result)}`))
  await Promise.race([once(api, "request"), ended])
  // An effect must see a resumable run and its own intent, even when the
  // first checkpoint publishes both. The previous stage is still recoverable.
  const pending = JSON.parse(readFileSync(stateFile))
  const intent = pending.rows["command.Command:held"].pending
  assert.equal(pending.run.outcome, "running")
  assert.equal(intent.op, "create")
  assert.equal(intent.run, pending.run.id)
  assert.equal(intent.plan, pending.run.plan)
  assert.equal(pending.serial, before.serial + 1)
  assert.deepEqual(JSON.parse(readFileSync(stateFile + ".bak")), before)
  const lock = () => JSON.parse(readFileSync(`${dir}/dev.lock`))
  const first = lock()
  const changes = watch(dir)
  try {
    const signal = AbortSignal.timeout(5000)
    while (lock().expires <= first.expires + lease) {
      await Promise.race([once(changes, "change", { signal }), ended])
      assert.equal(lock().holder, first.holder)
    }
    const other = await apply()
    assert.equal(calls.length, 1, "contender ran the command twice")
    assert.equal(other.code, 1, JSON.stringify(other))
    const [error] = JSON.parse(other.stderr || other.stdout).diagnostics
    assert.equal(error.code, "E_APPLY_IN_PROGRESS")
    assert.equal(error.holder, first.holder)
  } finally {
    changes.close()
  }
  calls[0].end("done")
  const result = await owner
  assert.equal(result.code, 0, JSON.stringify(result))
  const state = JSON.parse(readFileSync(`${dir}/dev.json`))
  assert.equal(state.rows["command.Command:held"].outputs.stdout, "done")
})