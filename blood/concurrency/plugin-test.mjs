// Run only against the Blood binary. The listener is a tripwire: plugin test must
// route requests to the fake or reject them, even with independent quick-mode jobs.
import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { once } from "node:events"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"

const exec = promisify(execFile)
const bin = resolve(process.argv[2] ?? "blood/out/thermite")
const root = resolve(import.meta.dirname, "../..")

test("plugin test keeps fake driver calls in process, including quick mode", async (t) => {
  const tmp = join(root, "blood/out/tmp")
  mkdirSync(tmp, { recursive: true })
  const cwd = mkdtempSync(join(tmp, "fake-isolation-"))
  const requests = []
  const listener = createServer((req, res) => {
    requests.push(req.url)
    res.writeHead(503, { connection: "close" }).end()
  })
  t.after(() => {
    listener.close()
    listener.closeAllConnections()
    rmSync(cwd, { recursive: true, force: true })
  })
  listener.listen(0, "127.0.0.1")
  await once(listener, "listening")
  const url = `http://127.0.0.1:${listener.address().port}`
  const plugin = join(cwd, "http")
  cpSync(join(root, "plugins/http"), plugin, { recursive: true })
  const cases = join(plugin, "tests")
  for (const name of readdirSync(cases)) if (name !== "fake.js") rmSync(join(cases, name))
  writeFileSync(join(cases, "pair.js"), `const http = thermite.plugin("./plugins/http", {})
http.Request("a", { url: "${url}/hooks/a", method: "PUT", expect: { status: 200 } })
http.Request("b", { url: "${url}/hooks/b", method: "PUT", expect: { status: 200 } })
`)
  const scratch = join(cwd, "scratch")
  mkdirSync(scratch)
  const env = { PATH: process.env.PATH, HOME: cwd, TMPDIR: scratch, CI: "1" }
  async function run(base, quick) {
    writeFileSync(join(cases, "test.json"), JSON.stringify({ base }))
    const args = ["plugin", "test", plugin, "--json", ...(quick ? ["--quick"] : [])]
    const result = await exec(bin, args, { cwd, env, timeout: 30000 }).catch(error => error)
    assert.deepEqual(requests, [], "a fake request reached the real listener")
    assert.deepEqual(readdirSync(scratch), [], "plugin test left scratch behind")
    assert.equal(result.code ?? 0, base === "HTTP_PROXY" ? 0 : 1, result.stderr || result.stdout)
    const report = JSON.parse(result.stdout)
    assert.equal(report.mode, "fake")
    assert.equal(report.cases.length, 1)
    if (base === "HTTP_PROXY") assert.equal(report.ok, true, result.stdout)
    else assert.match(result.stdout, /request of a fake's case doesn't leave this machine/)
  }
  for (const quick of [true, false]) {
    await run("HTTP_PROXY", quick)
    await run("ONLY_FAKE_BASE", quick)
  }
})

// Hold a local driver call open so the signal always lands during a real test,
// after the worker and its scratch exist. No external request or wall-clock sleep.
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  test(`plugin test removes scratch on ${signal}`, async (t) => {
    const tmp = join(root, "blood/out/tmp")
    mkdirSync(tmp, { recursive: true })
    const cwd = mkdtempSync(join(tmp, "plugin-stop-"))
    const listener = createServer()
    let child
    t.after(() => {
      if (child?.exitCode === null) child.kill("SIGTERM")
      listener.close()
      listener.closeAllConnections()
      rmSync(cwd, { recursive: true, force: true })
    })
    listener.listen(0, "127.0.0.1")
    await once(listener, "listening")
    const plugin = join(cwd, "http")
    cpSync(join(root, "plugins/http"), plugin, { recursive: true })
    const cases = join(plugin, "tests")
    rmSync(cases, { recursive: true })
    mkdirSync(cases)
    writeFileSync(join(cases, "test.json"), JSON.stringify({ local: true }))
    writeFileSync(join(cases, "hold.js"), `const http = thermite.plugin("./plugins/http", {})
http.Request("hold", { url: "http://127.0.0.1:${listener.address().port}/hold", method: "PUT" })
`)
    const scratch = join(cwd, "scratch")
    mkdirSync(scratch)
    const env = { PATH: process.env.PATH, HOME: cwd, TMPDIR: scratch, CI: "1" }
    const request = once(listener, "request", { signal: AbortSignal.timeout(15000) })
    child = spawn(bin, ["plugin", "test", plugin, "--quick", "--json"], { env, cwd, stdio: "ignore" })
    const ended = once(child, "close", { signal: AbortSignal.timeout(20000) })
    await Promise.race([request, ended.then(() => { throw new Error("worker stopped before request") })])
    assert.ok(readdirSync(scratch).includes(`thermite-plugin-test-${child.pid}`))
    child.kill(signal)
    assert.deepEqual(await ended, [code, null])
    assert.deepEqual(readdirSync(scratch), [])
  })
}
