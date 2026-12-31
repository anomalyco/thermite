import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { dirname, resolve } from "node:path"
import { test } from "node:test"

const bin = process.env.THERMITE_BIN ? resolve(process.env.THERMITE_BIN) : resolve(import.meta.dirname, "../out/thermite")
const scratch = process.env.TMPDIR ? resolve(process.env.TMPDIR) : resolve(import.meta.dirname, "../out/tmp")
const stateFile = ".thermite/state/_root/dev.json"

function project(t) {
  mkdirSync(scratch, { recursive: true })
  const dir = mkdtempSync(`${scratch}/lifecycle-`)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cwd = `${dir}/shop`
  const path = name => resolve(cwd, name)
  const cachePath = name => resolve(dir, ".cache/thermite", name)
  const read = name => readFileSync(path(name), "utf8")
  const json = name => JSON.parse(read(name))
  function write(name, value) {
    mkdirSync(dirname(path(name)), { recursive: true })
    writeFileSync(path(name), typeof value === "string" ? value : JSON.stringify(value))
  }
  function start(args, input) {
    return spawn(bin, [...args, "--json"], {
      stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
      cwd, timeout: 30000, killSignal: "SIGKILL",
      env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, NO_PROXY: "127.0.0.1" },
    })
  }
  async function run(args, code = 0, input = "") {
    const child = start(args, input)
    let out = "", err = ""
    child.stdout.on("data", data => { out += data })
    child.stderr.on("data", data => { err += data })
    if (input) child.stdin.end(input)
    const [exit, signal] = await once(child, "close")
    assert.equal(exit, code, `${args.join(" ")}: ${signal ?? exit}\n${out}${err}`)
    // Even apply can return one pretty-printed diagnostic before any events.
    // Otherwise each progress event and the final result occupy one line.
    const lines = out.trim().split("\n")
    return JSON.parse(lines.at(-1).startsWith("{") ? lines.at(-1) : out)
  }
  async function init(program) {
    write("thermite.js", program)
    const lock = await run(["lock"])
    await run(["stage", "new", "dev"])
    return lock
  }
  const staged = (command, code, ...args) => run([command, "--stage", "dev", ...args], code)
  async function apply(stage = "dev") {
    const result = await run(["apply", "--stage", stage])
    assert.equal(result.outcome, "converged")
  }
  return {
    path, cachePath, read, json, write, start, run, init, staged, apply,
    state: () => json(stateFile),
    plan: code => staged("plan", code),
    check: code => staged("refresh", code, "--check"),
    refresh: () => staged("refresh", 0, "--write"),
  }
}

const key = "box.Box:a"
const plugin = `const box = thermite.plugin("./box", {})\n`
const declare = (props, options = {}) => plugin + `box.Box("a", ${JSON.stringify(props)}, ${JSON.stringify(options)})\n`
const driver = readFileSync(new URL("./lifecycle-driver.mjs", import.meta.url), "utf8")
const plan = `
export function plan({ prior, props }) {
  if (props.size === "sideways") return { order: "sideways" }
  return prior && props.name && prior.inputs.name === props.name ? { order: "destroy-first" } : {}
}
`

async function box(t, props = { size: "s" }, options = {}, config = {}) {
  const p = project(t)
  p.write("box/manifest.json", { name: "box", contract: 1, config: {}, ctx: "local" })
  p.write("box/types.json", {
    "box.Box": {
      props: {
        name: { type: "string", replace: true },
        size: { type: "string", replace: true },
        code: { type: "string", replace: true, writeOnly: true },
      },
      outputs: { id: "string", label: { type: "string", restore: true }, stamp: "string" },
      plan: true, recovery: "upsert", ...config,
    },
  })
  p.write("box/plan.js", plan)
  p.write("box/driver.js", driver)
  const lock = await p.init(declare(props, options))
  function seed(name, props) {
    p.write(`out/${name}.json`, { props, outputs: { id: name, label: "original", stamp: "made" } })
  }
  const row = () => p.state().rows[key]
  const live = () => `out/${row().physical}.json`
  function edit(outputs) {
    const doc = p.json(live())
    Object.assign(doc.outputs, outputs)
    p.write(live(), doc)
  }
  return {
    ...p, lock, seed, row, edit,
    live: () => p.json(live()),
    set: (props, options) => p.write("thermite.js", declare(props, options)),
    calls: () => p.json("out/calls.json").map(c => `${c.op} ${c.name}`),
  }
}

function only(plan, ...actions) {
  assert.deepEqual(plan.diagnostics, [])
  assert.equal(plan.changes.length, 1)
  const [change] = plan.changes
  assert.deepEqual(change.actions, actions)
  assert.equal(change.key, key)
  return change
}

test("refresh distinguishes restorable output drift from platform-owned changes", async t => {
  const p = await box(t)
  await p.apply()
  const { label } = p.live().outputs
  const before = p.read(stateFile)
  p.edit({ label: "renamed", stamp: "touched" })
  assert.deepEqual((await p.plan()).changes, [])
  const report = await p.check(2)
  assert.deepEqual(report.drift, [{ key, status: "changed", diff: {}, outputs: {
    label: { state: label, live: "renamed", restore: true },
    stamp: { state: "made", live: "touched", restore: false },
  } }])
  assert.equal(report.diagnostics[0].code, "E_DRIFT_UNMANAGED")
  assert.equal(report.diagnostics[0].key, key)
  assert.match(report.diagnostics[0].fix, /refresh --write/)
  assert.equal(report.wrote, false)
  assert.equal(p.read(stateFile), before)
  assert.equal((await p.refresh()).wrote, true)
  assert.deepEqual(p.row().drift, { label: "renamed" })
  assert.equal(p.row().outputs.stamp, "touched")
  assert.equal(p.row().outputs.label, label)
  assert.deepEqual(only(await p.plan(), "update").diff, { "$outputs.label": { from: "renamed", to: label } })
  await p.apply()
  assert.equal(p.live().outputs.label, label)
  assert.equal(p.row().drift, undefined)
  await p.check(0)

  p.edit({ label: "renamed" })
  await p.refresh()
  only(await p.plan(), "update")
  p.edit({ label })
  assert.deepEqual((await p.refresh()).drift, [])
  assert.equal(p.row().drift, undefined)
  assert.deepEqual((await p.plan()).changes, [])
})

for (const fixed of [true, false]) {
  const order = fixed ? "destroy-first" : "create-first"
  test(`adopt then replace and ordinary replace both execute ${order}`, async t => {
    const props = fixed ? { name: "legacy", size: "s" } : { size: "s" }
    const p = await box(t, { ...props, size: "m" }, { adopt: "legacy" })
    p.seed("legacy", props)
    let old = "legacy"
    const calls = []
    for (const size of ["m", "l"]) {
      if (size === "l") p.set({ ...props, size })
      const plan = await p.plan()
      const change = size === "m" ? only(plan, "adopt", "replace") : only(plan, "replace")
      assert.deepEqual(change.replace, { order, because: ["size"] })
      assert.equal(plan.summary.replace, 1)
      await p.apply()
      const row = p.row()
      assert.equal(row.generation, size === "m" ? 2 : 3)
      assert.equal(row.replaced, undefined)
      assert.equal(p.live().props.size, size)
      assert.equal(row.physical === old, fixed)
      if (!fixed) assert(!existsSync(p.path(`out/${old}.json`)))
      const create = `create ${row.physical}`, destroy = `destroy ${old}`
      calls.push(...(fixed ? [destroy, create] : [create, destroy]))
      assert.deepEqual(p.calls(), calls)
      assert.deepEqual((await p.plan()).changes, [])
      old = row.physical
    }
    p.set({ ...props, size: "sideways" })
    assert.equal((await p.plan(1)).diagnostics[0].code, "E_PLUGIN_ERROR")
  })
}

test("protect blocks adoption that would replace, and takes precedence over retain", async t => {
  const props = { name: "kept", size: "s" }
  const p = await box(t, { ...props, size: "m" }, { protect: true, adopt: "kept" })
  p.seed("kept", props)
  const [blocked] = (await p.plan(1)).diagnostics
  assert.equal(blocked.code, "E_PROTECTED")
  assert.match(blocked.fix, /declare size as it is live/)
  p.set(props, { protect: true, retain: true, adopt: "kept" })
  await p.apply()
  p.write("thermite.js", plugin)
  const [forget] = (await p.plan(1)).diagnostics
  assert.equal(forget.code, "E_PROTECTED")
  assert.match(forget.message, /forget/)
  assert.equal((await p.staged("destroy", 1)).diagnostics[0].code, "E_PROTECTED")
  const ctx = p.row().ctx
  p.set(props, { protect: false, retain: true })
  await p.apply()
  const result = await p.staged("destroy")
  assert.deepEqual(result.left, [{ key, physical: "kept", ctx }])
  assert.deepEqual(p.state().rows, {})
  assert(!existsSync(p.path("out/calls.json")))
  assert.deepEqual(p.json("out/kept.json").props, props)
})

test("write-only adoption records the declared value without changing live data until rotation", async t => {
  const props = { name: "legacy", code: "5678" }
  const p = await box(t, props, { adopt: "legacy" })
  p.seed("legacy", { ...props, code: "1234" })
  assert.deepEqual(only(await p.plan(), "adopt").uncompared, ["code"])
  await p.apply()
  assert.equal(p.row().inputs.code, "5678")
  assert.equal(p.live().props.code, "1234")
  assert.deepEqual((await p.plan()).changes, [])
  p.set({ ...props, code: "9999" })
  assert.deepEqual(only(await p.plan(), "replace").replace.because, ["code"])
  await p.apply()
  assert.equal(p.live().props.code, "9999")
  assert.deepEqual((await p.plan()).changes, [])
})

test("a timed-out create retries the same intent and nonce; a new lifetime gets a fresh nonce", async t => {
  const props = { size: "s" }
  const timeouts = { create: "200ms", delete: "10m" }
  const p = await box(t, props, {}, { timeouts })
  assert.deepEqual((await p.run(["schema", "box.Box"])).timeouts, timeouts)
  for (const invalid of [{ create: "soon" }, { read: "1m" }]) {
    p.set(props, { timeouts: invalid })
    assert.equal((await p.plan(1)).diagnostics[0].code, "E_OPTION")
  }
  p.set(props)
  p.write("out/delay", "")
  const [failure] = (await p.staged("apply", 1)).failed
  assert.equal(failure.tag, "E_TIMEOUT")
  assert.match(failure.message, /create of box.Box:a ran past 200ms/)
  assert.match(failure.fix, /create: "400ms"/)
  const intent = p.row().pending
  assert.equal(intent.op, "create")
  assert.match(intent.nonce, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const first = p.json("out/calls.json")[0]
  assert.equal(first.nonce, intent.nonce)
  assert.equal(first.name, intent.physical)
  assert.equal(first.recovering, false)
  assert(existsSync(p.path(`out/${first.name}.json`)))
  const longer = { create: "30s" }
  p.set(props, { timeouts: longer })
  await p.apply()
  assert.deepEqual(p.json("out/calls.json"), [first, { ...first, recovering: true }])
  assert.equal(p.row().pending, null)
  assert.equal(p.row().physical, first.name)
  assert.deepEqual(p.row().timeouts, longer)
  assert.deepEqual((await p.plan()).changes, [])
  const changed = { ...longer, delete: "1h" }
  p.set(props, { timeouts: changed })
  assert.deepEqual((await p.plan()).changes[0].diff, { "$options.timeouts": { from: longer, to: changed } })
  await p.apply()
  assert.equal(p.calls().length, 2)
  await p.staged("destroy")
  rmSync(p.path("out/delay"))
  await p.apply()
  const fresh = p.json("out/calls.json").at(-1)
  assert.equal(fresh.op, "create")
  assert(fresh.nonce && fresh.nonce !== first.nonce)
})

test("pinned plugin bytes survive edits; relocking and advancing state each invalidate saved plans", async t => {
  const p = await box(t)
  const pin = p.lock.plugins["./box"]
  assert.match(pin.hash, /^sha256:[a-f0-9]{64}$/)
  assert.equal(pin.version, undefined)
  p.write("box/driver.js", driver.replace('"made"', '"new"'))
  const old = await p.plan()
  assert.equal(old.plugins.box.hash, pin.hash)
  const lock = await p.run(["lock"])
  assert.deepEqual(lock.added, ["./box"])
  assert.notEqual(lock.plugins["./box"].hash, pin.hash)
  async function stale(id) {
    const result = await p.staged("apply", 1, "--plan", id)
    assert.equal(result.diagnostics[0].code, "E_PLAN_STALE")
  }
  await stale(old.plan)
  assert(!existsSync(p.path("out/calls.json")))
  const current = await p.plan()
  await p.staged("apply", 0, "--plan", current.plan)
  assert.equal(p.live().outputs.stamp, "new")
  assert.equal(p.json(`${stateFile}.bak`).serial, p.state().serial - 1)
  await stale(current.plan)
  assert.equal(p.calls().length, 1)
})

test("a missing file cannot silently turn an approved update into a create", async t => {
  const p = project(t)
  const program = content => `const file = thermite.plugin("thermite:file", {})
file.File("note", { path: "out/note", content: "${content}", mode: "644" })`
  await p.init(program("one"))
  await p.apply()
  await p.check(0)
  rmSync(p.path("out/note"))
  assert.deepEqual((await p.check(2)).drift, [{ key: "file.File:note", status: "gone" }])
  p.write("thermite.js", program("two"))
  const [failure] = (await p.staged("apply", 1)).failed
  assert.equal(failure.tag, "E_RESOURCE_GONE")
  assert.match(failure.fix, /refresh/)
  assert(!existsSync(p.path("out/note")))
  await p.refresh()
  assert.deepEqual((await p.plan()).changes[0].actions, ["create"])
  await p.apply()
  assert.equal(p.read("out/note"), "two")
  rmSync(p.path("out/note"))
  mkdirSync(p.path("out/note"))
  const unreadable = await p.check(1)
  assert.equal(unreadable.failed[0].code, "file.NotAFile")
  assert.deepEqual(unreadable.drift, [])
})

function build(command) {
  return `const build = thermite.plugin("thermite:build", {})
const file = thermite.plugin("thermite:file", {})
const site = build.Build("site", {
  cwd: "web", command: ${JSON.stringify(command)}, inputs: [thermite.asset("web/src")], output: "dist",
})
file.File("stamp", { path: "out/" + thermite.stage, content: site.hash })
return { key: site.key, path: site.path, hash: site.hash }`
}

test("build keys cache across stages and missing output is rebuilt only after refresh", async t => {
  const p = project(t)
  p.write("web/src/a", "one")
  await p.init(build(["sh", "-c", "mkdir -p dist && cp src/a dist/a && echo built >> builds"]))
  const first = (await p.plan()).outputs
  assert.match(first.key, /^sha256:[a-f0-9]{64}$/)
  assert.equal(first.path, "web/dist")
  assert.deepEqual(first.hash, { $pending: "build.Build:site.hash" })
  assert(!existsSync(p.path("web/dist")))
  await p.apply()
  const hash = p.read("out/dev")
  assert.match(hash, /^sha256:[a-f0-9]{64}$/)
  assert.equal(p.state().outputs.key, first.key)
  await p.apply()
  await p.run(["stage", "new", "prod"])
  await p.apply("prod")
  assert.equal(p.read("web/builds"), "built\n")
  assert.equal(p.read("out/prod"), hash)

  async function updates() {
    const plan = await p.plan()
    assert.deepEqual(plan.changes.map(c => [c.key, c.actions]).sort(), [
      ["build.Build:site", ["update"]], ["file.File:stamp", ["update"]],
    ])
    assert.notEqual(plan.outputs.key, first.key)
  }
  p.write("web/src/a", "two")
  await updates()
  await p.apply()
  const rebuilt = p.read("out/dev")
  assert.notEqual(rebuilt, hash)
  assert.equal(p.read("web/dist/a"), "two")
  rmSync(p.path("web/dist"), { recursive: true })
  assert.deepEqual((await p.plan()).changes, [])
  assert.deepEqual((await p.check(2)).drift[0].outputs.hash, { state: rebuilt, live: null, restore: true })
  await p.refresh()
  await updates()
  await p.apply()
  assert.equal(p.read("web/builds"), "built\n".repeat(3))
  assert.equal(p.state().outputs.hash, rebuilt)
  await p.staged("destroy")
  assert.equal(p.read("web/dist/a"), "two")
  assert(!existsSync(p.path("web/dist.thermite-build.json")))
})

test("typed build failures block deployment of the dependent stamp", async t => {
  const p = project(t)
  p.write("web/src/a", "one")
  await p.init(build(["true"]))
  for (const [command, tag, message] of [
    [["sh", "-c", "echo broken >&2; exit 2"], "build.Failed", /exited with 2:\nbroken/],
    [["true"], "build.NoOutput", /there is no web\/dist/],
    [["missing-thermite-builder"], "build.NotFound", /missing-thermite-builder/],
  ]) {
    p.write("thermite.js", build(command))
    const result = await p.staged("apply", 1)
    assert.equal(result.failed[0].tag, tag)
    assert.match(result.failed[0].message, message)
    assert.equal(result.blocked[0].key, "file.File:stamp")
    assert(!existsSync(p.path("out/dev")))
  }
})

async function localApi(t, respond) {
  const server = createServer(respond)
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return `http://127.0.0.1:${server.address().port}`
}

test("HTTP reads at plan, sends only on change, escapes secret JSON and deletes on destroy", async t => {
  const p = project(t)
  const calls = []
  const base = await localApi(t, async (req, res) => {
    let body = ""
    for await (const chunk of req) body += chunk
    const op = `${req.method} ${req.url}`
    calls.push({ op, headers: req.headers, body })
    const [status, data] = {
      "POST /hooks": [201, { id: 1 }],
      "GET /version": [200, { version: "1.2.3", regions: ["eu", "us"] }],
      "DELETE /hooks/1": [204],
      "GET /broken": [500, { error: "broken" }],
    }[op] ?? [404, {}]
    res.writeHead(status, { "content-type": "application/json" })
    res.end(JSON.stringify(data))
  })
  const token = 'tok"en'
  const api = `const http = thermite.plugin("thermite:http", { token: thermite.secret("API") })\n`
  const hook = trigger => api + `
const hook = http.Request("hook", {
  url: "${base}/hooks", json: { name: "deploy", key: thermite.secret("API") },
  expect: { status: 201 }, triggers: [${trigger}],
  destroy: { url: "${base}/hooks/1", method: "DELETE" },
})
const version = http.get({ url: "${base}/version" })
const missing = http.find({ url: "${base}/missing" })
return { status: hook.status, body: hook.body, version: version.json.version, region: version.json.regions[0], missing: missing === null }`
  await p.init(hook(1))
  await p.run(["secret", "set", "API"], 0, token)
  const { outputs } = await p.plan()
  assert.equal(outputs.version, "1.2.3")
  assert.equal(outputs.region, "eu")
  assert.equal(outputs.missing, true)
  assert.deepEqual(calls.map(c => c.op).sort(), ["GET /missing", "GET /version"])
  await p.apply()
  const writes = () => calls.filter(c => !c.op.startsWith("GET"))
  const [post] = writes()
  assert.equal(post.headers["content-type"], "application/json")
  assert.deepEqual(JSON.parse(post.body), { name: "deploy", key: token })
  assert.equal(p.state().outputs.status, 201)
  assert.equal(p.state().outputs.body, '{"id":1}')
  for (const name of [stateFile, `${stateFile}.bak`]) assert(!p.read(name).includes(JSON.stringify(token)))
  await p.apply()
  assert.equal(writes().length, 1)
  p.write("thermite.js", hook(2))
  assert.deepEqual((await p.plan()).changes[0].actions, ["update"])
  await p.apply()
  await p.staged("destroy")
  assert.deepEqual(writes().map(c => c.op), ["POST /hooks", "POST /hooks", "DELETE /hooks/1"])
  for (const call of calls) assert.equal(call.headers.authorization, `Bearer ${token}`)

  for (const [body, code] of [
    [`http.get({ url: "${base}/missing" })`, "E_NOT_FOUND"],
    [`http.get({ url: "${base}/broken" })`, "E_READ_FAILED"],
    [`http.Request("x", { url: "${base}/hooks", body: "x", json: {} })`, "E_PLUGIN_REFUSED"],
  ]) {
    p.write("thermite.js", api + body)
    assert.equal((await p.plan(1)).diagnostics[0].code, code)
  }
  p.write("thermite.js", api + `http.Request("x", { url: "${base}/hooks", body: "x", expect: { status: [200, 204] } })`)
  const [failure] = (await p.staged("apply", 1)).failed
  assert.equal(failure.tag, "http.Failed")
  assert.match(failure.message, /answered 201, and 200 or 204 was expected/)
})

test("refresh refuses an interrupted effect; applying again replays it and clears pending state", async t => {
  const p = project(t)
  let attempts = 0
  const base = await localApi(t, (req, res) => {
    if (++attempts === 1) child.kill("SIGKILL")
    else res.end("again")
  })
  await p.init(`const http = thermite.plugin("thermite:http", {})
http.Request("once", { url: "${base}/once", method: "POST" })`)
  const child = p.start(["apply", "--stage", "dev"])
  const [, signal] = await once(child, "close")
  assert.equal(signal, "SIGKILL")
  assert.equal(attempts, 1)
  // Expire the killed writer's lease without waiting for wall time.
  const lease = ".thermite/state/_root/dev.lock"
  p.write(lease, { ...p.json(lease), expires: 0 })
  const interrupted = await p.check(3)
  assert.deepEqual(interrupted.interrupted, ["http.Request:once"])
  assert.equal(interrupted.checked, 0)
  assert.deepEqual((await p.staged("status")).pending, interrupted.interrupted)
  await p.apply()
  assert.equal(attempts, 2)
  assert.equal(p.state().rows["http.Request:once"].outputs.body, "again")
  await p.check(0)
})

test("a plugin's predicted output depends on its own producer, even when forwarding a pending input", async t => {
  const p = await box(t)
  p.write("box/plan.js", `
export function plan({ props }) {
  return props.name === undefined ? {} : { outputs: { id: props.name } }
}`)
  // Each logical box gets its own physical object even when their output IDs coincide.
  p.write("box/driver.js", `
export async function apply({ props, physical }) {
  return { outputs: { id: props.name ?? physical, label: "label", stamp: "made" } }
}
export async function read({ row }) { return { props: row.inputs, outputs: row.outputs } }
export async function destroy() {}`)
  p.write("thermite.js", plugin + `
const first = box.Box("first", { size: "s" })
const second = box.Box("second", { name: first.id })
box.Box("third", { size: second.id })
const fourth = box.Box("fourth", { name: "fixed" })
box.Box("fifth", { size: fourth.id })`)
  await p.run(["lock"])
  const { changes } = await p.plan()
  const change = name => changes.find(c => c.key === "box.Box:" + name)
  assert.deepEqual(change("second").props.name, { $pending: "box.Box:first.id" })
  assert.deepEqual(change("third").props.size, { $pending: "box.Box:second.id" })
  assert.deepEqual(change("third").deps, ["box.Box:second"])
  assert.equal(change("fifth").props.size, "fixed")
  await p.apply()
  const { rows } = p.state()
  const id = rows["box.Box:first"].outputs.id
  assert.equal(rows["box.Box:second"].outputs.id, id)
  assert.equal(rows["box.Box:third"].inputs.size, id)
  assert.deepEqual((await p.plan()).changes, [])
})

test("without cached packs only built-ins can run before lock", async t => {
  const local = await box(t)
  await local.apply()
  rmSync(local.cachePath("packs"), { recursive: true })
  const [missing] = (await local.plan(1)).diagnostics
  assert.equal(missing.code, "E_PROVIDER_UNLOCKED")
  assert.equal(missing.fix, "run thermite lock")
  await local.run(["lock"])
  assert.deepEqual((await local.plan()).changes, [])

  const builtin = project(t)
  await builtin.init(`const random = thermite.plugin("thermite:random", {})
random.Id("a", { byteLength: 2 })`)
  await builtin.apply()
  rmSync(builtin.cachePath("packs"), { recursive: true })
  assert.deepEqual((await builtin.plan()).changes, [])
  assert.equal((await builtin.staged("destroy")).outcome, "converged")
})
