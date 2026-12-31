// Frozen Rust 0.0.0 (sha256 9e426407e7fc56618342adfdb9010d4de73d5b1c9e8fe9ae650c6135fbab97e0).
// Rust locked a loopback tarball of box/, set sample with a dummy key and planned blue.
// After applying blue, Rust was killed during DELETE /blue, before the server acted.
// Only the lease expiry is backdated. The archive server is gone; never run lock here.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const binary = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))
const fixture = fileURLToPath(new URL("./upgrade-rust/", import.meta.url))
const frozen = name => readFileSync(join(fixture, name), "utf8")
const plan = JSON.parse(frozen("plan.json"))
const sample = "synthetic-berry-42"
const state = ".thermite/state/_root/dev.json"

async function project(t, interrupted) {
  const cwd = mkdtempSync(join(homedir(), ".thermite-upgrade-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  function write(name, text) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true })
    writeFileSync(join(cwd, name), text, { mode: 0o600 })
  }
  const read = name => readFileSync(join(cwd, name), "utf8")
  const program = frozen("thermite.js")
  write("thermite.js", interrupted ? program.replace('"blue"', '"green"') : program)
  write("thermite.lock", frozen("thermite.lock"))
  write(".thermite/key", "1".padStart(64, "0"))
  write(".thermite/secrets.json", frozen("secrets.json"))
  const hash = plan.plugins.box.hash.replace(":", "-")
  cpSync(join(fixture, "box"), join(cwd, ".cache/thermite/packs", hash), { recursive: true })
  write(state, frozen(interrupted ? "interrupted.json" : "empty.json"))
  if (interrupted) write(".thermite/state/_root/dev.lock", frozen("expired.lock"))
  else write(".thermite/plans/_root/dev/" + plan.plan.replace(":", "-") + ".json", frozen("plan.json"))

  const live = new Set(interrupted ? ["/blue", "/green"] : [])
  const calls = []
  const server = createServer((req, res) => {
    calls.push(req.method + " " + req.url)
    if (req.headers["x-sample"] !== sample) res.statusCode = 403
    else if (req.method === "PUT") {
      if (live.has(req.url)) res.statusCode = 409
      live.add(req.url)
    } else if (!live.has(req.url)) res.statusCode = 404
    else if (req.method === "DELETE") live.delete(req.url)
    res.end()
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => server.close())
  const env = { HOME: cwd, TMPDIR: cwd, BOX_URL: "http://127.0.0.1:" + server.address().port }
  async function run(command, ...args) {
    const argv = [command, "--stage", "dev", "--json", ...args]
    const { stdout, stderr } = await promisify(execFile)(binary, argv, { cwd, env, timeout: 30_000 })
    assert.equal(stderr, "")
    assert.ok(!stdout.includes(sample))
    assert.ok(!read(state).includes(sample))
    assert.equal(read("thermite.lock"), frozen("thermite.lock"))
    assert.equal(read(".thermite/secrets.json"), frozen("secrets.json"))
    if (command === "refresh") return JSON.parse(stdout)
    const result = JSON.parse(stdout.trim().split("\n").at(-1))
    assert.equal(result.outcome, "converged")
    return result
  }
  return { run, live, calls, snapshot: () => JSON.parse(read(state)) }
}

async function verify(p, name, generation) {
  const snapshot = p.snapshot()
  assert.equal(snapshot.run.outcome, "converged")
  assert.deepEqual(snapshot.outputs, { id: name })
  assert.deepEqual(Object.keys(snapshot.rows), ["box.Box:one"])
  const row = snapshot.rows["box.Box:one"]
  assert.equal(row.physical, name)
  assert.equal(row.generation, generation)
  assert.equal(row.pending, null)
  assert.equal(row.replaced, undefined)
  assert.deepEqual([...p.live], ["/" + name])
  const refresh = await p.run("refresh", "--check")
  assert.equal(refresh.checked, 1)
  assert.deepEqual(refresh.drift, [])
  assert.deepEqual((await p.run("apply")).applied, [])
  assert.deepEqual(p.snapshot(), snapshot)
  await p.run("destroy")
  assert.deepEqual(p.snapshot().rows, {})
  assert.equal(p.live.size, 0)
}

test("apply a Rust plan with its sealed sample and cached pack while the archive is offline", async t => {
  const p = await project(t, false)
  const result = await p.run("apply", "--plan", plan.plan)
  assert.equal(result.plan, plan.plan)
  assert.deepEqual(result.applied, [{ key: "box.Box:one", actions: ["create"] }])
  await verify(p, "blue", 1)
  assert.deepEqual(p.calls, ["PUT /blue", "GET /blue", "DELETE /blue"])
})

test("resume a Rust replacement by retiring blue without creating green again", async t => {
  const p = await project(t, true)
  assert.equal(p.snapshot().run.outcome, "running")
  const result = await p.run("apply")
  assert.deepEqual(result.applied, [{ key: "box.Box:one", actions: ["delete"] }])
  await verify(p, "green", 2)
  assert.deepEqual(p.calls, ["DELETE /blue", "GET /green", "DELETE /green"])
})
