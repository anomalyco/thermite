import assert from "node:assert/strict"
import test from "node:test"
import { project } from "./providers-fixture.mjs"

const key = ".thermite/key"
const secrets = ".thermite/secrets.json"
const state = ".thermite/state/_root/dev.json"
const set = async (p, name, status = 0) =>
  JSON.parse(await p.run(["secret", "set", name, "--json"], status, `synthetic-berry-${name}`))

test("simultaneous first writes retain every secret under one stage key across restarts", async t => {
  const p = project(t)
  p.hidden.push("synthetic-berry-")
  const names = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"]
  await p.start(`return { ${names.map(name => `${name}: thermite.secret("${name}")`).join(", ")} }`)
  assert.throws(() => p.read(key), { code: "ENOENT" })
  const writes = await Promise.all(names.map(name => set(p, name)))
  const saved = p.read(key)
  assert.match(saved, /^[0-9a-f]{64}$/)
  assert.deepEqual(Object.keys(JSON.parse(p.read(secrets))).sort(), names.toSorted())
  assert.equal(new Set(writes.map(w => w.fingerprint)).size, names.length)
  // No in-process caches: apply opens every local value and seals the stack outputs.
  await p.stage("apply")
  const outputs = (await p.stage("status")).outputs
  for (const { secret, fingerprint } of writes) assert.equal(outputs[secret].fingerprint, fingerprint)
  assert.equal(p.read(key), saved)
  p.checkStore()
})

test("a missing or wrong key or a damaged vault never discards the existing store", async t => {
  const p = project(t)
  await p.start("return {}")
  await set(p, "first")
  const original = p.read(secrets)
  const saved = p.read(key)
  p.remove(key)
  assert.equal((await set(p, "extra", 1)).diagnostics[0].code, "E_STATE_KEY")
  assert.throws(() => p.read(key), { code: "ENOENT" })
  p.write(key, "ab".repeat(32), 0o600)
  assert.equal((await set(p, "extra", 1)).diagnostics[0].code, "E_STATE_KEY")
  assert.equal(p.read(secrets), original)
  p.write(key, saved)
  await set(p, "extra")
  assert.equal(p.read(key), saved)
  p.write(secrets, "{")
  assert.equal((await set(p, "new", 1)).diagnostics[0].code, "E_STATE")
  assert.equal(p.read(secrets), "{")
})

test("missing key blocks its own stage without blocking another stage", async t => {
  const p = project(t)
  await p.start('return { value: thermite.secret("first") }')
  const { fingerprint } = await set(p, "first")
  await p.stage("apply")
  const original = p.read(state)
  assert.match(JSON.parse(original).outputs.value.$sealed, /^sealed:v1:/)
  assert.equal(JSON.parse(original).outputs.value.fingerprint, fingerprint)
  await p.run(["stage", "new", "other"])
  p.remove(key)
  p.remove(secrets)
  p.remove(".thermite/plans")
  p.write("thermite.js", "return {}")
  assert.equal((await set(p, "extra", 1)).diagnostics[0].code, "E_STATE_KEY")
  const failed = JSON.parse(await p.run(["apply", "--stage", "dev", "--json"], 1))
  assert.equal(failed.diagnostics[0].code, "E_STATE_KEY")
  await p.run(["apply", "--stage", "other", "--json"])
  assert.throws(() => p.read(key), { code: "ENOENT" })
  assert.equal(p.read(state), original)
})

test("a different project lock cannot read or overwrite the original local vault", async t => {
  const p = project(t)
  await p.start('return { token: thermite.secret("token") }')
  await set(p, "token")
  const original = p.read(secrets)
  const lock = JSON.parse(p.read("thermite.lock"))
  p.write("thermite.lock", JSON.stringify({ ...lock, id: "prj_abcdef123456" }))
  assert.equal((await p.stage("plan", 1)).diagnostics[0].code, "E_STATE")
  assert.equal((await set(p, "other", 1)).diagnostics[0].code, "E_STATE")
  assert.equal(p.read(secrets), original)
})

test("removing a local stage forgets only its own named secrets and key", async t => {
  const p = project(t)
  await p.start('return { token: thermite.secret("token") }')
  const first = await set(p, "token")
  await p.run(["stage", "new", "prod"])
  const prod = JSON.parse(await p.run(["secret", "set", "token", "--stage", "prod", "--json"], 0, "synthetic-prod"))
  await p.run(["stage", "rm", "dev"])
  for (const path of [key, secrets]) assert.throws(() => p.read(path), { code: "ENOENT" })
  await p.run(["stage", "new", "dev"])
  assert.equal((await p.stage("plan", 1)).diagnostics[0].code, "E_SECRET_MISSING")
  assert.notEqual((await set(p, "token")).fingerprint, first.fingerprint)
  const kept = JSON.parse(await p.run(["plan", "--stage", "prod", "--json"]))
  assert.equal(kept.outputs.token.fingerprint, prod.fingerprint)
})
