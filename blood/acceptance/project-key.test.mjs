import assert from "node:assert/strict"
import test from "node:test"
import { loopback, project } from "./providers-fixture.mjs"

const key = ".thermite/key"

test("init, status, plan, apply and refresh need no key until a secret is stored", async t => {
  const p = project(t)
  await p.run(["init"])
  await p.stage("status")
  const first = await p.stage("plan")
  assert.deepEqual(await p.stage("plan"), first)
  assert.throws(() => p.read(key), { code: "ENOENT" })
  await p.stage(`apply --plan ${first.plan}`)
  assert.throws(() => p.read(key), { code: "ENOENT" })
  await p.stage("refresh")
  assert.throws(() => p.read(key), { code: "ENOENT" })
  await p.run(["secret", "set", "api-token", "--stage", "dev", "--json"], 0, "synthetic-token\n")
  assert.match(p.read(key), /^[0-9a-f]{64}$/)
})

test("versioned external secret reads stay keyless and detect rotation; unversioned reads create a key", async t => {
  let version = "v1"
  const api = await loopback(t, (req) => ({
    status: 200,
    body: req.path === "/versioned" ? { version, value: "secret-" + version } : { value: "unversioned-secret" },
  }))
  const p = project(t)
  p.write("plugins/vault/manifest.json", JSON.stringify({ name: "vault", contract: 1, config: {}, ctx: "vault" }))
  p.write("plugins/vault/types.json", JSON.stringify({
    "vault.getVersioned": {
      kind: "read",
      secret: true,
      args: { id: { type: "string", required: true } },
      result: { object: { version: "string", value: { type: "string", secret: true } } },
    },
    "vault.getPlain": {
      kind: "read",
      secret: true,
      args: { id: { type: "string", required: true } },
      result: { object: { value: { type: "string", secret: true } } },
    },
    "vault.Target": {
      props: { token: { type: "string", required: true, secret: true } },
      outputs: { length: "number" },
      errors: [],
      delete: { kind: "delete" },
      recovery: "upsert",
    },
  }))
  p.write("plugins/vault/driver.js", `
export async function getVersioned() {
  const r = await fetch("${api.url}/versioned", { seal: ["$.value"] })
  return await r.json()
}
export async function getPlain() {
  const r = await fetch("${api.url}/plain", { seal: ["$.value"] })
  return await r.json()
}
export async function apply({ props }) {
  await fs.write("applied.txt", props.token, { mode: 0o600 })
  return { physical: "target-1", outputs: { length: 1 } }
}
export async function read({ physical }) {
  if ((await fs.stat("applied.txt")) === null) return null
  return { physical, props: {}, outputs: { length: 1 } }
}
export async function destroy() {
  await fs.remove("applied.txt")
}
`)
  p.write("thermite.js", `
const v = thermite.plugin("./plugins/vault", {})
const s = v.getVersioned({ id: "tok" })
v.Target("app", { token: s.value })
export const ok = true
`)
  await p.run(["lock", "--json"])
  await p.run(["stage", "new", "dev", "--json"])
  const plan1 = await p.stage("plan")
  assert.equal(plan1.summary.create, 1)
  assert.equal(plan1.pins.secrets["read:vault.getVersioned:tok#value"].pin.by, "version")
  assert.equal(plan1.pins.secrets["read:vault.getVersioned:tok#value"].pin.version, "v1")
  assert.equal(plan1.pins.secrets["read:vault.getVersioned:tok#value"].pin.fingerprint, undefined)
  assert.throws(() => p.read(key), { code: "ENOENT" })

  await p.stage(`apply --plan ${plan1.plan}`)
  assert.equal(p.read("applied.txt"), "secret-v1")
  assert.throws(() => p.read(key), { code: "ENOENT" })

  // No-op when version unchanged.
  const noop = await p.stage("plan")
  assert.equal(noop.summary.update, 0)
  assert.throws(() => p.read(key), { code: "ENOENT" })

  // Rotate version -> plan detects change and updates without needing a key.
  version = "v2"
  const plan2 = await p.stage("plan")
  assert.equal(plan2.summary.update, 1)
  assert.equal(plan2.pins.secrets["read:vault.getVersioned:tok#value"].status, "rotated")
  assert.throws(() => p.read(key), { code: "ENOENT" })
  await p.stage(`apply --plan ${plan2.plan}`)
  assert.equal(p.read("applied.txt"), "secret-v2")
  assert.throws(() => p.read(key), { code: "ENOENT" })

  // Switching to an unversioned secret read requires a keyed HMAC fingerprint -> creates key.
  p.write("thermite.js", `
const v = thermite.plugin("./plugins/vault", {})
const s = v.getPlain({ id: "tok" })
v.Target("app", { token: s.value })
export const ok = true
`)
  const plan3 = await p.stage("plan")
  assert.match(plan3.pins.secrets["read:vault.getPlain:tok#value"].pin.fingerprint, /^fp:[0-9a-f]{12}$/)
  assert.match(p.read(key), /^[0-9a-f]{64}$/)
})
