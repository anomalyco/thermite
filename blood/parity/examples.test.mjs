import assert from "node:assert/strict"
import { test } from "node:test"
import { compareExample } from "./examples.mjs"
import { digest } from "./outcomes.mjs"

const file = ".thermite/state/_root/dev.json"
const c = { area: "plan", fixture: "example-services-applied" }

function sample(serial, hex) {
  const body = { base: { serial }, pins: { secrets: {} }, outputs: { pet: hex } }
  const plan = digest(body)
  const stdout = JSON.stringify({ plan, ...body }, null, 2)
  const outputs = { hex, base64url: Buffer.from(hex, "hex").toString("base64url") }
  const initial = { [file]: JSON.stringify({ serial, rows: { id: { type: "random.Id", outputs } } }) }
  const after = { ...initial, [".thermite/plans/_root/dev/" + plan.replace(":", "-") + ".json"]: stdout }
  const records = [{ args: ["plan", "--json"], one: { stdout }, after }]
  return { stdout, files: {}, trace: { initial, records } }
}

test("new journal and generated values still require matching plan, state and output", () => {
  const want = sample(13, "ab123456")
  const got = sample(9, "cd123456")
  compareExample(c, got, want)
  assert.equal(got.stdout, want.stdout)
  const wrong = sample(9, "cd123456")
  wrong.trace.initial[file] = wrong.trace.initial[file].replace("cd123456", "00123456")
  assert.throws(() => compareExample(c, wrong, sample(13, "ab123456")), assert.AssertionError)
})

test("a changed saved plan, printed digest or unbacked serial is not a new project identity", () => {
  const make = () => sample(9, "cd123456")
  const got = make()
  const record = got.trace.records[0]
  const plan = Object.keys(record.after).find(p => p.includes("/plans/"))
  record.after[plan] = record.after[plan].replace("cd123456", "ab123456")
  assert.throws(() => compareExample(c, got, make()), assert.AssertionError)
  const printed = make()
  printed.trace.records[0].one.stdout = printed.stdout.replace("cd123456", "ab123456")
  assert.throws(() => compareExample(c, printed, make()), /printed plan digest/)
  const moved = make()
  moved.trace.initial[file] = moved.trace.records[0].after[file] = moved.trace.initial[file].replace('"serial":9', '"serial":7')
  assert.throws(() => compareExample(c, moved, make()), assert.AssertionError)
})
