import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { compareOutcomes } from "./outcomes.mjs"

const path = ".thermite/state/_root/dev.json"
const args = ["--stage", "dev", "--json"]
const json = JSON.stringify

// Two independent creates, followed by a plan. Allocation order and checkpoint
// count can vary; the selected output still has to refer to the same resource.
function trace(serial, ids = ["item-000001", "item-000002"]) {
  const base = { project: "test", stack: ".", stage: "dev", rows: {}, serial: 1 }
  const keys = ["a", "b"]
  const rows = Object.fromEntries(keys.map((key, i) => [key, {
    key, type: "fake.Item", physical: key, outputs: { id: ids[i] },
  }]))
  const resources = Object.fromEntries(keys.map((key, i) => [key, {
    id: ids[i], type: "fake.Item", physical: key,
  }]))
  const state = { ...base, rows, serial, outputs: { selected: ids[0] } }
  const log = keys.map(physical => ({ kind: "create", type: "fake.Item", physical }))
  const after = {
    [path]: json(state),
    [path + ".bak"]: json({ ...base, rows, serial: serial - 1 }),
    "fake-cloud.json": json({ seq: 2, resources, log }),
  }
  const body = { base: { serial }, stack: ".", stage: "dev" }
  const plan = "sha256:" + createHash("sha256").update(json(body)).digest("hex")
  const file = ".thermite/plans/_root/dev/" + plan.replace(":", "-") + ".json"
  const output = stdout => ({ code: 0, stdout: json(stdout) + "\n", stderr: "" })
  return {
    initial: { [path]: json(base) },
    records: [
      { args: ["apply", ...args], one: output({ outcome: "converged", serial }), after },
      { args: ["plan", ...args], one: output({ plan, ...body }), after: { ...after, [file]: json({ plan, ...body, $reads: {} }) } },
    ],
  }
}

test("checkpoint counts and allocation order can differ without losing identity", () => {
  const other = trace(5, ["item-000002", "item-000001"])
  assert.equal(compareOutcomes(trace(7), other), "")
  const { after } = other.records[1]
  const state = JSON.parse(after[path])
  state.outputs.selected = state.rows.b.outputs.id
  for (const step of other.records) step.after[path] = json(state)
  assert.match(compareOutcomes(trace(7), other), /outputs.selected/)
})

test("serial, backup and plan must be independently valid even if both hosts agree", () => {
  const bad = trace(5)
  bad.records[0].one.stdout = json({ outcome: "converged", serial: 4 })
  assert.match(compareOutcomes(bad, bad), /outcome serial/)
  const missing = trace(5)
  delete missing.records[0].after[path + ".bak"]
  assert.match(compareOutcomes(missing, missing), /invalid backup/)
  const corrupt = trace(5)
  const { after } = corrupt.records[1]
  const file = Object.keys(after).find(k => k.startsWith(".thermite/plans/"))
  after[file] = after[file].replace('"serial":5', '"serial":4')
  assert.match(compareOutcomes(corrupt, corrupt), /invalid plan digest/)
})

test("effects cannot be repeated or moved between commands", () => {
  const other = trace(5)
  const { after } = other.records[0]
  const cloud = JSON.parse(after["fake-cloud.json"])
  cloud.log.push({ ...cloud.log[0], kind: "effect" })
  after["fake-cloud.json"] = json(cloud)
  assert.match(compareOutcomes(trace(7), other), /0 apply: mutations/)
})

test("a crash case must hit the kill point", () => {
  const bad = { ...trace(5), killed: true }
  assert.match(compareOutcomes(bad, bad), /invalid termination/)
})

// The last command has identical results. The difference exists only in the
// write-ahead intent captured immediately after the kill.
test("a successful retry cannot hide a changed pending intent", () => {
  function crash(serial, op) {
    const t = trace(serial)
    const first = t.records[0]
    const before = JSON.parse(t.initial[path])
    const plan = Object.keys(t.records[1].after).find(k => k.startsWith(".thermite/plans/"))
    const body = { base: { serial: 1 }, stack: ".", stage: "dev" }
    const id = "sha256:" + createHash("sha256").update(json(body)).digest("hex")
    const file = plan.replace(/sha256-\w+/, id.replace(":", "-"))
    const holder = "run-12-100"
    const run = { id: holder, plan: id, base: 1, outcome: "running" }
    const row = { key: "a", type: "fake.Item", pending: { op, run: holder, plan: id } }
    t.killed = true
    t.records.unshift({
      args: first.args,
      one: { code: "SIGKILL", stdout: "", stderr: "" },
      after: {
        [path]: json({ ...before, serial: 3, run, rows: { a: row } }),
        [path + ".bak"]: json({ ...before, serial: 2, run }),
        [path.replace(".json", ".lock")]: json({ holder, pid: 12, expires: 1600 }),
        [file]: json({ plan: id, ...body }),
      },
    })
    for (const step of t.records) step.after[file] = json({ plan: id, ...body })
    return t
  }
  assert.equal(compareOutcomes(crash(7, "create"), crash(5, "create")), "")
  assert.match(compareOutcomes(crash(7, "create"), crash(5, "update")), /kill: .*pending.op/)
})
