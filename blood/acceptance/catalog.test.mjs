// A large plugin with a single small resource, a read and a cold type.
// Equal-length changes distinguish range reads from both eager parsing
// and accepting unauthenticated catalog bytes.
import assert from "node:assert/strict"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { project } from "./providers-fixture.mjs"

const program = `const p = thermite.plugin("./demo", {})
const name = p.meta.getName({}).name
const item = p.live.Item("x", { name })
return { id: item.id }`

async function fixture(t) {
  const p = project(t)
  p.write("demo/manifest.json", JSON.stringify({ name: "demo", contract: 1, config: {}, ctx: "local" }))
  const types = JSON.stringify({
    $defaults: { outputs: { id: "string" }, recovery: "upsert" },
    "demo.live.Item": { props: { name: "string" }, driver: { tag: "active" } },
    "demo.cold.Item": { props: {}, driver: { tag: "unused", padding: "x".repeat(1 << 20) } },
    "demo.meta.getName": { kind: "read", args: {}, result: { object: { name: "string" } } },
  })
  p.write("demo/types.json", types)
  p.write("demo/driver.js", `
    export async function query() { return { name: "example" } }
    export async function apply({ props, def }) {
      if (def.driver.tag !== "active") throw new Error("missing driver data")
      return { physical: props.name, outputs: { id: props.name } }
    }
    export async function read({ physical }) { return { physical, props: { name: physical }, outputs: { id: physical } } }
    export async function destroy({ def }) {
      if (def.driver.tag !== "active") throw new Error("missing driver data")
    }
  `)
  await p.start(program)
  const lock = JSON.parse(p.read("thermite.lock"))
  const pin = lock.plugins["./demo"]
  assert.match(pin.catalog, /^sha256:[0-9a-f]{64}$/)
  const cache = join(p.env.HOME, ".cache/thermite")
  const pack = join(cache, "packs", pin.hash.replace(":", "-"))
  const index = join(cache, "catalogs", pin.hash.replace(":", "-") + ".json")
  const schema = async (args = [], code = 0) => JSON.parse(await p.run(["schema", ...args, "--json"], code))
  return { p, types, pack, index, schema, lock }
}

test("pinned catalogs load only referenced types, including state-only operations", async t => {
  const { p, types, pack, schema } = await fixture(t)
  const listing = (await schema()).plugins.demo
  assert.deepEqual(listing.types, ["demo.cold.Item", "demo.live.Item"])
  assert.deepEqual(listing.reads, ["demo.meta.getName"])
  const full = await schema(["demo"])
  assert.equal(full.types["demo.live.Item"].outputs.id.type, "string")
  assert.equal(full.types["demo.meta.getName"].kind, "read")
  writeFileSync(join(pack, "types.json"), types.replace("unused", "edited"))
  assert.deepEqual((await schema()).plugins.demo, listing)
  assert.equal((await schema(["demo.cold.Item"], 1)).diagnostics[0].code, "E_PROVIDER_UNLOCKED")
  assert.equal((await schema(["demo"], 1)).diagnostics[0].code, "E_PROVIDER_UNLOCKED")
  assert.equal((await schema(["demo.live.Item"])).kind, "resource")
  assert.equal((await p.stage("plan")).summary.create, 1)
  await p.stage("apply")
  assert.equal((await p.stage("status")).outputs.id, "example")
  p.remove("thermite.js")
  await p.stage("refresh --check")
  await p.stage("destroy")
})

test("tampered metadata, requested definitions and driver code fail closed; lock repairs them", async t => {
  const { p, types, pack, index, lock } = await fixture(t)
  for (const [path, changed] of [
    [index, readFileSync(index, "utf8") + " "],
    [join(pack, "types.json"), types.replace("active", "forged")],
    [join(pack, "driver.js"), "export function apply() {}"],
  ]) {
    writeFileSync(path, changed)
    const failed = await p.stage("plan", 1)
    assert.equal(failed.diagnostics[0].code, "E_PROVIDER_UNLOCKED")
    await p.run(["lock"])
    assert.deepEqual(JSON.parse(p.read("thermite.lock")), lock)
  }
  const expected = await p.stage("plan")
  rmSync(index)
  assert.deepEqual(await p.stage("plan"), expected)
  delete lock.plugins["./demo"].catalog
  p.write("thermite.lock", JSON.stringify(lock))
  assert.deepEqual(await p.stage("plan"), expected)
  p.write("demo/types.json", types.replace('"demo.cold.Item":{"props":{}', '"demo.cold.Item":{"bogus":{}'))
  assert.equal(JSON.parse(await p.run(["lock", "--json"], 1)).diagnostics[0].code, "E_PLUGIN_LOAD")
})

test("split types/ pinned catalogs load only referenced service ranges and fail closed on tamper", async t => {
  const p = project(t)
  p.write("demo/manifest.json", JSON.stringify({ name: "demo", contract: 1, config: {}, ctx: "local" }))
  const live = JSON.stringify({ "demo.live.Item": { props: { name: "string" }, driver: { tag: "active" } } })
  const cold = JSON.stringify({ "demo.cold.Item": { props: {}, driver: { tag: "unused", padding: "x".repeat(1 << 20) } } })
  p.write("demo/types/_defaults.json", JSON.stringify({ $defaults: { outputs: { id: "string" }, recovery: "upsert" } }))
  p.write("demo/types/_root.json", JSON.stringify({ "demo.getRegion": { kind: "read", args: {}, result: "string" } }))
  p.write("demo/types/live.json", live)
  p.write("demo/types/cold.json", cold)
  p.write("demo/types/meta.json", JSON.stringify({ "demo.meta.getName": { kind: "read", args: {}, result: { object: { name: "string" } } } }))
  p.write("demo/driver.js", `
    export async function query() { return { name: "example" } }
    export async function apply({ props, def }) {
      if (def.driver.tag !== "active") throw new Error("missing driver data")
      return { physical: props.name, outputs: { id: props.name } }
    }
    export async function read({ physical }) { return { physical, props: { name: physical }, outputs: { id: physical } } }
    export async function destroy() {}
  `)
  await p.start(program)
  const lock = JSON.parse(p.read("thermite.lock"))
  const pin = lock.plugins["./demo"]
  assert.match(pin.catalog, /^sha256:[0-9a-f]{64}$/)
  const cache = join(p.env.HOME, ".cache/thermite")
  const pack = join(cache, "packs", pin.hash.replace(":", "-"))
  const index = join(cache, "catalogs", pin.hash.replace(":", "-") + ".json")
  const schema = async (args = [], code = 0) => JSON.parse(await p.run(["schema", ...args, "--json"], code))

  const listing = (await schema()).plugins.demo
  assert.deepEqual(listing.types, ["demo.cold.Item", "demo.live.Item"])
  assert.deepEqual(listing.reads, ["demo.getRegion", "demo.meta.getName"])
  const full = await schema(["demo"])
  assert.equal(full.types["demo.live.Item"].outputs.id.type, "string")
  assert.equal(full.types["demo.getRegion"].kind, "read")

  // Equal-length tamper of cold service file does not affect listing, live type, or plan/apply.
  writeFileSync(join(pack, "types/cold.json"), cold.replace("unused", "edited"))
  assert.deepEqual((await schema()).plugins.demo, listing)
  assert.equal((await schema(["demo.cold.Item"], 1)).diagnostics[0].code, "E_PROVIDER_UNLOCKED")
  assert.equal((await schema(["demo"], 1)).diagnostics[0].code, "E_PROVIDER_UNLOCKED")
  assert.equal((await schema(["demo.live.Item"])).kind, "resource")
  assert.equal((await p.stage("plan")).summary.create, 1)
  await p.run(["lock"])

  // Tampering live service, adding an extra file in types/, or adding types.json fails closed; lock repairs.
  for (const [path, changed] of [
    [join(pack, "types/live.json"), live.replace("active", "forged")],
    [join(pack, "types/extra.json"), "{}"],
    [join(pack, "types.json"), "{}"],
  ]) {
    writeFileSync(path, changed)
    assert.equal((await p.stage("plan", 1)).diagnostics[0].code, "E_PROVIDER_UNLOCKED")
    await p.run(["lock"])
    assert.deepEqual(JSON.parse(p.read("thermite.lock")), lock)
  }

  // Missing catalog falls back to eager split-dir load.
  const expected = await p.stage("plan")
  rmSync(index)
  assert.deepEqual(await p.stage("plan"), expected)
})
