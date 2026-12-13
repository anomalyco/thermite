import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { once } from "node:events"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../", import.meta.url))
const bin = resolve(process.env.THERMITE_BIN || join(root, "blood/out/thermite"))

export function project(t, providers = [], example) {
  const scratch = mkdtempSync(join(homedir(), ".thermite-providers-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const cwd = join(scratch, "examples/thermite-test")
  mkdirSync(cwd, { recursive: true })
  for (const name of providers) {
    cpSync(join(root, "plugins", name), join(scratch, "plugins", name), {
      recursive: true, filter: path => !path.endsWith("/tests"),
    })
  }
  if (example) cpSync(join(root, "examples", example), cwd, {
    recursive: true, filter: path => !path.endsWith("/.thermite") && !path.endsWith("/thermite.lock"),
  })

  // No inherited provider variables, profiles, or home directory.
  const env = { PATH: "/usr/bin:/bin", HOME: scratch, CI: "1" }
  const read = path => readFileSync(join(cwd, path), "utf8")
  function write(path, contents, mode) {
    const file = join(cwd, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents, { mode })
  }
  const hidden = []
  function clean(text) {
    for (const marker of hidden) assert.ok(!text.includes(marker), "synthetic secret exposed")
  }
  function checkStore() {
    for (const folder of [".thermite/state", ".thermite/plans"]) {
      for (const file of readdirSync(join(cwd, folder), { recursive: true, withFileTypes: true })) {
        if (file.isFile()) clean(readFileSync(join(file.parentPath, file.name), "utf8"))
      }
    }
  }
  async function run(args, expected = 0, input = "") {
    const { error, stdout, stderr } = await new Promise(done => {
      const child = execFile(bin, args, { cwd, env, timeout: 120_000, maxBuffer: 8 << 20 },
        (error, stdout, stderr) => done({ error, stdout, stderr }))
      child.stdin.end(input || undefined)
    })
    clean(stdout + stderr)
    const status = error ? error.code : 0
    assert.ok([expected].flat().includes(status), `${args.join(" ")} exited ${status}: ${stderr}\n${stdout.slice(-2500)}`)
    return stdout
  }
  async function start(source) {
    if (source) write("thermite.js", source)
    await run(["lock"])
    await run(["stage", "new", "dev"])
  }
  async function stage(action, expected = 0) {
    const text = await run([...action.split(" "), "--stage", "dev", "--json"], expected)
    if (!["apply", "destroy"].includes(action.split(" ")[0])) return JSON.parse(text)
    const result = JSON.parse(text.trim().split("\n").at(-1))
    if (expected === 0) assert.equal(result.outcome, "converged")
    return result
  }
  return { env, read, write, hidden, checkStore, run, start, stage,
    remove: path => rmSync(join(cwd, path), { recursive: true }),
    state: () => JSON.parse(read(".thermite/state/_root/dev.json")),
  }
}

// Serve the plugins' pure fakes over HTTP to inspect the actual requests.
export async function loopback(t, handle, initial = {}) {
  const api = { state: initial, calls: [] }
  let failure
  const server = createServer(async (req, res) => {
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks).toString()
      const { pathname: path, searchParams } = new URL(req.url, "http://localhost")
      const body = raw && req.headers["content-type"]?.includes("json") ? JSON.parse(raw) : raw
      const request = { method: req.method, path, query: Object.fromEntries(searchParams), headers: req.headers, body, raw, url: req.url }
      api.calls.push(request)
      const answer = handle(request, api.state)
      api.state = answer.state ?? api.state
      res.writeHead(answer.status, { "content-type": "application/json", ...answer.headers })
      res.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body))
    } catch (error) {
      failure ??= error
      res.writeHead(400).end()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(async () => {
    await new Promise(done => server.close(done))
    if (failure) throw failure
  })
  api.url = `http://127.0.0.1:${server.address().port}`
  return api
}
