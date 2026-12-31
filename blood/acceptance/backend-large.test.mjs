// The built-in file driver accepts inline program text just like a Worker
// upload. Use two different physical files to exercise digest reuse.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { backend, fixture, dev } from "./backend-fake.mjs"
import { readLocal } from "../scripts/read-local.mjs"

const script = "/*" + "0123456789abcdef".repeat(8192) + "*/export default {fetch(){return new Response('hi')}}"
const digest = createHash("sha256").update(JSON.stringify(script)).digest("hex")

function program(rev) {
  return `const files = thermite.plugin("thermite:file", {})
const code = "/*" + "0123456789abcdef".repeat(8192) + "*/export default {fetch(){return new Response('hi')}}"
files.File("one", { path: "out/one.js", content: code })
files.File("two", { path: "out/two.js", content: code })
files.File("small", { path: "out/rev", content: "${rev}" })
return { revision: "${rev}" }
`
}

async function prepare(t, local) {
  const { fake, checkout } = await fixture(t, local)
  const a = checkout()
  await a.init()
  if (!local) await a.cmd("stage", "new", "dev")
  a.write("thermite.js", program(1))
  await a.cmd("lock")
  const plan = await a.cmd("plan", ...dev)
  await a.cmd("apply", ...dev, "--plan", plan.plan)
  for (const name of ["one", "two"]) assert.equal(readFileSync(join(a.cwd, "out", name + ".js"), "utf8"), script)
  return { fake, a, checkout }
}

test("large inline code is shared across S3 plans and rows and never resent for a small update", async t => {
  const { fake, a, checkout } = await prepare(t, false)
  const large = fake.calls.filter(c => c.method === "PUT" && c.body.length >= script.length)
  assert.equal(large.length, 1)
  assert.ok(large[0].url.pathname.endsWith(`/blobs/${digest}.json`))
  assert.equal(large[0].headers["if-none-match"], "*")
  const start = fake.calls.length
  a.write("thermite.js", program(2))
  await a.cmd("apply", ...dev)
  const changes = fake.calls.slice(start)
  assert.ok(changes.filter(c => c.method === "PUT").length > 1)
  assert.ok(changes.every(c => c.body.length < 16384 && c.responseBytes < 16384))
  const fresh = checkout(a)
  const cold = fake.calls.length
  assert.deepEqual((await fresh.cmd("plan", ...dev)).changes, [])
  assert.ok(fake.calls.slice(cold).filter(c => c.responseBytes >= script.length).length <= 1)
  assert.equal(existsSync(join(fresh.cwd, ".thermite")), false, "fresh remote checkout must not create .thermite/")
  // The local cache must not be sufficient authority for a committed object.
  const cache = join(a.cache, "objects")
  const cached = readdirSync(cache, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile())
    .map(f => join(f.parentPath, f.name))
  assert.ok(cached.length > 0, "expected cached remote blob under ~/.cache/thermite/objects")
  for (const file of cached) writeFileSync(file, "damaged")
  assert.deepEqual((await a.cmd("plan", ...dev)).changes, [])
  assert.equal((await a.cmd("status", ...dev)).outputs.revision, "2")
})

test("remote-backend repo creates no .thermite directory across lock, plan, apply and destroy", async t => {
  const { checkout } = await fixture(t, false)
  const a = checkout()
  a.write("thermite.js", program(1))
  await a.cmd("lock")
  assert.equal(existsSync(join(a.cwd, ".thermite")), false)
  await a.cmd("backend", "set", backend)
  await a.cmd("stage", "new", "dev")
  await a.cmd("schema")
  const plan = await a.cmd("plan", ...dev)
  await a.cmd("apply", ...dev, "--plan", plan.plan)
  assert.equal((await a.cmd("status", ...dev)).outputs.revision, "1")
  assert.equal(existsSync(join(a.cwd, ".thermite")), false)
  assert.ok(existsSync(join(a.cache, "packs")), "expected packs in shared cache")
  assert.ok(existsSync(join(a.cache, "objects")), "expected remote object cache in shared cache")
  await a.cmd("destroy", ...dev)
  await a.cmd("stage", "rm", "dev")
  assert.equal(existsSync(join(a.cwd, ".thermite")), false)
})

test("local heads and backups share the same immutable code, detect damage, and recover", async t => {
  const { a } = await prepare(t, true)
  const state = ".thermite/state/_root/dev.json"
  const head = () => JSON.parse(readFileSync(join(a.cwd, state), "utf8"))
  const root = join(a.cwd, ".thermite/journal", head().generation)
  const blob = join(root, "blobs", digest + ".json")
  const original = readFileSync(blob)
  assert.equal(JSON.parse(original), script)
  const inode = statSync(blob).ino
  a.write("thermite.js", program(2))
  await a.cmd("apply", ...dev)
  assert.equal(statSync(blob).ino, inode)
  assert.ok(statSync(join(a.cwd, state)).size < 16384)
  assert.equal(readLocal(a.cwd, state + ".bak").serial, head().serial - 1)
  assert.equal(readLocal(a.cwd, state).outputs.revision, "2")
  const all = readdirSync(join(a.cwd, ".thermite"), { recursive: true, withFileTypes: true })
  const copies = all.filter(f => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(script))
  assert.equal(copies.length, 1)
  writeFileSync(blob, "bad")
  assert.equal((await a.run(["status", ...dev], "", 1)).diagnostics[0].code, "E_STATE")
  writeFileSync(blob, original)
  assert.deepEqual((await a.cmd("plan", ...dev)).changes, [])
  await a.cmd("destroy", ...dev)
  await a.cmd("stage", "rm", "dev")
  assert.throws(() => statSync(root), { code: "ENOENT" })
})
