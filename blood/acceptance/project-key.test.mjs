import assert from "node:assert/strict"
import test from "node:test"
import { project } from "./providers-fixture.mjs"

const key = ".thermite/key"

test("init, status and a saved plan need no key until apply", async t => {
  const p = project(t)
  await p.run(["init"])
  await p.stage("status")
  const first = await p.stage("plan")
  assert.deepEqual(await p.stage("plan"), first)
  assert.throws(() => p.read(key), { code: "ENOENT" })
  await p.stage(`apply --plan ${first.plan}`)
  assert.match(p.read(key), /^[0-9a-f]{64}$/)
})
