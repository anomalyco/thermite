// The fake sees actual driver requests, not the host's start events (which
// can all precede a serial loop over the drivers).
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { EventEmitter, once } from "node:events"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { resolve } from "node:path"
import { test } from "node:test"
import { readLocal } from "../scripts/read-local.mjs"

if (!process.argv[2]) throw new Error("usage: node blood/concurrency/test.mjs <thermite binary>")
const bin = resolve(process.argv[2])
const scratch = resolve(import.meta.dirname, "../out/tmp")
const watchdog = Number(process.env.PROBE_TIMEOUT_MS ?? 5000)
const root = `const a = p.Item("a", { name: "a" })`
const graph = `${root}
p.Item("b", { name: "b" })
p.Item("c", { name: "c", parent: a.id })`
const stage = ".thermite/state/_root"
const keys = (rows) => rows.map(row => row.key).sort()

async function project(t, program, lease = 60000, setup) {
  mkdirSync(scratch, { recursive: true })
  const cwd = mkdtempSync(`${scratch}/probe-`)
  const active = new Set()
  const events = new EventEmitter()
  const calls = []
  const live = new Map()
  const server = createServer(async (req, res) => {
    let body = ""
    for await (const chunk of req) body += chunk
    const name = req.url.slice(1)
    const call = {
      op: `${req.method} ${name}`, body, res,
      answer(status = 200) {
        assert(!res.destroyed && !res.writableEnded, `${this.op} no longer open`)
        if (req.method === "POST" && status === 200) live.set(name, `id-${name}`)
        if (req.method === "DELETE") live.delete(name)
        res.writeHead(status, { connection: "close" })
        res.end(live.get(name) ?? "")
      },
    }
    calls.push(call)
    if (req.method === "GET") call.answer(live.has(name) ? 200 : 404)
    events.emit("change")
  })
  t.after(async () => {
    for (const run of active) run.child.kill("SIGKILL")
    server.close()
    server.closeAllConnections()
    await Promise.allSettled([...active].map(run => run.done))
    rmSync(cwd, { recursive: true, force: true })
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  cpSync(resolve(import.meta.dirname, "probe"), `${cwd}/probe`, { recursive: true })
  setup?.(cwd)
  writeFileSync(`${cwd}/thermite.js`, `const p = thermite.plugin("./probe", {})\n${program}\n`)
  const env = {
    PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, NO_PROXY: "127.0.0.1",
    PROBE_URL: `http://127.0.0.1:${server.address().port}`, THERMITE_LOCK_LEASE_MS: String(lease),
  }
  function start(...args) {
    const child = spawn(bin, [...args, "--json"], {
      cwd, env, stdio: ["ignore", "pipe", "pipe"], timeout: watchdog * 5, killSignal: "SIGKILL",
    })
    const run = { child, out: "", err: "" }
    active.add(run)
    child.stdout.on("data", data => { run.out += data })
    child.stderr.on("data", data => { run.err += data })
    run.done = once(child, "close").then(([code, signal]) => {
      active.delete(run)
      events.emit("change")
      return { code, signal }
    })
    run.check = async (code = 0) => {
      const result = await run.done
      assert.equal(result.code, code, `${args}: ${result.signal ?? result.code}\n${run.out}${run.err}`)
    }
    return run
  }
  const trace = () => calls.map(call => call.op)
  async function until(run, description, ready) {
    const signal = AbortSignal.timeout(watchdog)
    while (!ready()) {
      if (!active.has(run) || signal.aborted) {
        assert.fail(`waiting for ${description}; saw ${trace()}\n${run.out}${run.err}`)
      }
      await once(events, "change", { signal }).catch(error => {
        if (!signal.aborted) throw error
      })
    }
  }
  async function request(run, index, op) {
    await until(run, op, () => calls.length > index)
    assert.equal(calls[index].op, op)
    return calls[index]
  }
  await start("lock").check()
  await start("stage", "new", "dev").check()
  return {
    apply: () => start("apply", "--stage", "dev"),
    abort: () => start("abort", "--stage", "dev"),
    destroy: () => start("destroy", "--stage", "dev"),
    calls, trace, request, until, events, live,
    lock: `${cwd}/${stage}/dev.lock`,
    rows: () => readLocal(cwd, `${stage}/dev.json`).rows,
  }
}

test("shared driver sources preserve plugin selection and fresh module state", async t => {
  const program = `const q = thermite.plugin("./second", {})
    const a = p.Item("a", { name: "a" })
    const b = q.Item("b", { name: "b" })
    p.Item("c", { name: "c", parent: b.id })
    q.Item("d", { name: "d", parent: a.id })`
  const p = await project(t, program, undefined, cwd => {
    cpSync(`${cwd}/probe`, `${cwd}/second`, { recursive: true })
    for (const name of ["probe", "second"]) {
      for (const file of ["manifest.json", "types.json"]) {
        const path = `${cwd}/${name}/${file}`
        writeFileSync(path, readFileSync(path, "utf8").replaceAll("probe", name))
      }
      writeFileSync(`${cwd}/${name}/label.js`, `let calls = 0
        export function label() { return "${name}-" + (++calls) }`)
      writeFileSync(`${cwd}/${name}/driver.js`, `import { label } from "./label.js"
        export async function apply({ props }) {
          const id = label() + "-" + props.name
          await fetch(env.get("PROBE_URL") + "/" + id, { method: "POST" })
          return { physical: props.name, outputs: { id } }
        }`)
    }
  })
  const run = p.apply()
  for (const n of [2, 4]) {
    await p.until(run, `wave of calls ending at ${n}`, () => p.calls.length >= n)
    for (const call of p.calls.slice(n - 2, n)) call.answer()
  }
  await run.check()
  assert.deepEqual(p.trace().sort(), ["POST probe-1-a", "POST probe-1-c", "POST second-1-b", "POST second-1-d"])
})

test("independent creates reach the fake before either reply", async t => {
  const p = await project(t, graph)
  const run = p.apply()
  await p.until(run, "both POSTs", () => p.calls.length >= 2)
  assert.deepEqual(p.trace().sort(), ["POST a", "POST b"])
  for (const call of p.calls) assert(!call.res.destroyed && !call.res.writableEnded)
  // A free slot must admit c while b is still running.
  const sibling = p.calls.find(c => c.op === "POST b")
  p.calls.find(c => c.op === "POST a").answer()
  const child = await p.request(run, 2, "POST c")
  assert.equal(child.body, "id-a")
  child.answer()
  sibling.answer()
  await run.check()
  assert.equal(p.calls.length, 3)
  assert.deepEqual(Object.keys(p.rows()).sort(), ["probe.Item:a", "probe.Item:b", "probe.Item:c"])
})

test("dependent consumes its parent's answer, no repeats, reverse delete order", async t => {
  const p = await project(t, `${root}\np.Item("c", { name: "c", parent: a.id })`)
  const run = p.apply()
  ;(await p.request(run, 0, "POST a")).answer()
  const child = await p.request(run, 1, "POST c")
  assert.equal(child.body, "id-a")
  child.answer()
  await run.check()
  await p.apply().check()
  assert.equal(p.calls.length, 2)
  const destroy = p.destroy()
  ;(await p.request(destroy, 2, "DELETE c")).answer()
  ;(await p.request(destroy, 3, "DELETE a")).answer()
  await destroy.check()
  assert.equal(p.calls.length, 4)
  assert.deepEqual(p.rows(), {})
})

test("failure blocks only the dependent; retry leaves committed sibling alone", async t => {
  const p = await project(t, graph)
  const run = p.apply()
  for (let i = 0; i < 2; i++) {
    await p.until(run, "root request", () => p.calls.length > i)
    const call = p.calls[i]
    call.answer(call.op === "POST a" ? 409 : 200)
  }
  await run.check(1)
  assert.deepEqual(p.trace().sort(), ["POST a", "POST b"])
  const result = JSON.parse(run.out.trim().split("\n").at(-1))
  assert.deepEqual(keys(result.applied), ["probe.Item:b"])
  assert.deepEqual(keys(result.failed), ["probe.Item:a"])
  assert.deepEqual(result.blocked, [{ key: "probe.Item:c", by: ["probe.Item:a"] }])
  const retry = p.apply()
  await p.until(retry, "retry a", () => p.calls.slice(2).some(c => c.op === "POST a"))
  p.calls.at(-1).answer()
  const child = await p.request(retry, p.calls.length, "POST c")
  assert.equal(child.body, "id-a")
  child.answer()
  await retry.check()
  assert.deepEqual(p.trace().slice(2).filter(op => !op.startsWith("GET")), ["POST a", "POST c"])
  assert.deepEqual(Object.keys(p.rows()).sort(), ["probe.Item:a", "probe.Item:b", "probe.Item:c"])
  assert.equal(result.failed[0].tag, "probe.Refused", JSON.stringify(result.failed))
})

test("lease renews during a blocked create and excludes a second apply", async t => {
  const lease = 900
  const p = await project(t, root, lease)
  const run = p.apply()
  const held = await p.request(run, 0, "POST a")
  const read = () => JSON.parse(readFileSync(p.lock))
  const watcher = watch(resolve(p.lock, ".."), () => p.events.emit("change"))
  try {
    const initial = read()
    const contend = async () => {
      const contender = p.apply()
      await p.until(contender, "contender exit or duplicate work", () =>
        contender.child.exitCode !== null || p.calls.slice(1).some(call => call.op === "POST a"))
      assert.equal(p.calls.length, 1, `second apply entered while first POST was held: ${p.trace()}\n${contender.out}`)
      await contender.check(1)
      const [error] = JSON.parse(contender.err || contender.out).diagnostics
      assert.equal(error.code, "E_APPLY_IN_PROGRESS")
      assert.equal(error.holder, initial.holder)
    }
    await contend()
    // Even on a stalled heartbeat, challenge the lock with a real writer.
    const stalled = await p.until(run, "renewal beyond initial lease", () => {
      const lock = read()
      assert.equal(lock.holder, initial.holder)
      return lock.expires > initial.expires + lease
    }).catch(error => error)
    await contend()
    if (stalled) throw stalled
  } finally {
    watcher.close()
  }
  held.answer()
  await run.check()
  assert.deepEqual(p.trace(), ["POST a"])
})

test("restart after remote commit before reply observes instead of recreating", async t => {
  const p = await project(t, root)
  const run = p.apply()
  await p.request(run, 0, "POST a")
  p.live.set("a", "committed")
  run.child.kill("SIGKILL")
  assert.equal((await run.done).signal, "SIGKILL")
  // Advance just the dead owner's expiry, without sleeping or changing state.
  const lock = JSON.parse(readFileSync(p.lock))
  writeFileSync(p.lock, JSON.stringify({ ...lock, expires: 0 }))
  await p.apply().check()
  assert.deepEqual(p.trace(), ["POST a", "GET a"])
  assert.equal(p.rows()["probe.Item:a"].outputs.id, "committed")
})

async function deletingGraph(t, lease) {
  const p = await project(t, graph, lease)
  const create = p.apply()
  for (let i = 0; i < 3; i++) {
    await p.until(create, "create graph", () => p.calls.length > i)
    p.calls[i].answer()
  }
  await create.check()
  const run = p.destroy()
  await p.until(run, "two open DELETEs", () => p.calls.length >= 5)
  assert.deepEqual(p.trace().slice(3).sort(), ["DELETE b", "DELETE c"])
  const rows = p.rows()
  assert.equal(rows["probe.Item:a"].pending, null)
  for (const name of ["b", "c"]) assert.equal(rows[`probe.Item:${name}`].pending.op, "delete")
  return { p, run, b: p.calls.find(c => c.op === "DELETE b"), c: p.calls.find(c => c.op === "DELETE c") }
}

test("destroy overlaps independent deletes and keeps its lease while one is blocked", async t => {
  const lease = 900
  const { p, run, b, c } = await deletingGraph(t, lease)
  const read = () => JSON.parse(readFileSync(p.lock))
  const watcher = watch(resolve(p.lock, ".."), () => p.events.emit("change"))
  try {
    b.answer()
    await p.until(run, "sibling checkpoint", () => !p.rows()["probe.Item:b"])
    const initial = read()
    await p.until(run, "renewal beyond original expiry", () => {
      const lock = read()
      assert.equal(lock.holder, initial.holder)
      return lock.expires > initial.expires + lease
    })
    const contender = p.destroy()
    await contender.check(1)
    const [error] = JSON.parse(contender.err || contender.out).diagnostics
    assert.equal(error.code, "E_APPLY_IN_PROGRESS")
    assert.equal(error.holder, initial.holder)
    assert.equal(p.calls.length, 5)
  } finally {
    watcher.close()
  }
  c.answer()
  ;(await p.request(run, 5, "DELETE a")).answer()
  await run.check()
  assert.deepEqual(p.rows(), {})
})

test("destroy abort drains the wave and retry only deletes the remaining parent", async t => {
  const { p, run, b, c } = await deletingGraph(t)
  await p.abort().check()
  c.answer()
  b.answer()
  await run.check(3)
  assert.equal(JSON.parse(run.out.trim().split("\n").at(-1)).outcome, "incomplete")
  assert.deepEqual(Object.keys(p.rows()), ["probe.Item:a"])
  const retry = p.destroy()
  ;(await p.request(retry, 5, "DELETE a")).answer()
  await retry.check()
  assert.deepEqual(p.rows(), {})
})

test("destroy loses ownership before a reply, preserves the intent and can recover", async t => {
  const p = await project(t, root)
  const create = p.apply()
  ;(await p.request(create, 0, "POST a")).answer()
  await create.check()
  const run = p.destroy()
  const held = await p.request(run, 1, "DELETE a")
  const before = p.rows()
  assert.equal(before["probe.Item:a"].pending.op, "delete")
  const successor = { ...JSON.parse(readFileSync(p.lock)), holder: "successor" }
  writeFileSync(p.lock, JSON.stringify(successor))
  held.answer()
  await run.check(1)
  // Events are one JSON object per line; the terminal diagnostic is pretty-printed.
  const error = JSON.parse(run.out.slice(run.out.lastIndexOf("\n{") + 1)).diagnostics[0]
  assert.equal(error.code, "E_STATE")
  assert.match(error.message, /lock lost/)
  assert.deepEqual(JSON.parse(readFileSync(p.lock)), successor)
  assert.deepEqual(p.rows(), before)
  writeFileSync(p.lock, JSON.stringify({ ...successor, expires: 0 }))
  const retry = p.destroy()
  ;(await p.request(retry, 2, "DELETE a")).answer()
  await retry.check()
  assert.deepEqual(p.rows(), {})
})

test("a ready parent gets a slot ahead of leaves but its child still waits", async t => {
  const leaves = Array.from({ length: 16 }, (_, i) => `p.Item("leaf${i}", { name: "leaf${i}" })`).join("\n")
  const p = await project(t, `${leaves}\n${root}\np.Item("c", { name: "c", parent: a.id })`)
  const run = p.apply()
  await p.until(run, "first 16 requests", () => p.calls.length >= 16)
  assert.equal(p.calls.length, 16)
  assert(!p.trace().includes("POST c"))
  const parent = p.calls.find(call => call.op === "POST a")
  assert(parent, "a full pool of leaves would strand the dependency chain")
  parent.answer()
  // Leave fifteen calls blocked while the last leaf and the child take the free slot.
  await p.until(run, "first refill", () => p.calls.length >= 17)
  p.calls[16].answer()
  await p.until(run, "second refill", () => p.calls.length >= 18)
  assert.equal(p.calls.find(call => call.op === "POST c").body, "id-a")
  for (const call of p.calls) if (!call.res.writableEnded) call.answer()
  await run.check()
  assert.equal(Object.keys(p.rows()).length, 18)
})
