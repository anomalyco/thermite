// Audit one host's retained 10-2, 10-3 and 10-5 crash runs without assuming
// both schedulers had reached the same point at SIGKILL. No processes or API calls.
// node blood/parity/recovery.mjs <scratch> [blood|rust]
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { readLocal } from "../scripts/read-local.mjs"

const [, , root, host = "blood"] = process.argv
if (!root || !["blood", "rust"].includes(host)) {
  throw new Error("usage: node blood/parity/recovery.mjs <scratch> [blood|rust] (see recovery.md)")
}
const read = (dir, file) => JSON.parse(readFileSync(join(dir, file), "utf8"))
const cloud = dir => read(dir, "fake-cloud.json")
const state = dir => readLocal(dir, ".thermite/state/_root/prod.json")
const steps = join(root, "steps")
const counts = list => Object.fromEntries(Object.entries(Object.groupBy(list, x => x.kind)).map(([k, v]) => [k, v.length]))
const expected = {
  2: { codes: ["SIGKILL", 3, 1], rows: 12, live: 11, effects: ["fake.command.Command:edge/purge"], failure: "fake.ecs.InsufficientCapacity" },
  3: { codes: ["SIGKILL", 0, 0, 0], rows: 299, live: 299, effects: ["fake.command.Command:purge"] },
  5: { codes: ["SIGKILL", 1], rows: 1, live: 1, effects: [], failure: "fake.s3.BucketNotEmpty" },
}
const cases = JSON.parse(readFileSync(new URL("cases/crash_scenarios.json", import.meta.url), "utf8"))
for (const [id, want] of Object.entries(expected)) {
  const c = cases.find(c => c.name.startsWith("scenario 10-operations/" + id + "-"))
  const dir = join(steps, "crash-" + c.name.replace(/[^a-z0-9]+/gi, "-") + "-" + host)
  const fixture = cloud(join(root, "fixture-" + c.fixture))
  const snapshots = readdirSync(dir).sort().map(n => join(dir, n))
  const commands = snapshots.map(d => read(d, "command.json"))
  assert.deepEqual(commands.map(c => c.code), want.codes)
  const result = i => JSON.parse(commands.at(i).stdout.trim().split("\n").at(-1))
  if (want.failure) {
    assert.equal(result(-1).outcome, "failed")
    assert.deepEqual(result(-1).failed.map(f => f.tag), [want.failure])
  }
  const first = snapshots[0]
  const last = snapshots.at(-1)
  const killed = state(first)
  const final = state(last)
  const a = cloud(first)
  const b = cloud(last)
  const pending = Object.keys(killed.rows).filter(k => killed.rows[k].pending)
  const writes = b.log.slice(fixture.log.length)
  const replayed = []
  const inFlight = []
  assert.deepEqual(a.log.slice(0, fixture.log.length), fixture.log)
  assert.deepEqual(b.log.slice(0, a.log.length), a.log)
  assert.equal(Object.keys(b.resources).length, want.live)
  for (const [key, row] of Object.entries(killed.rows)) {
    if (!row.pending && (id !== "5" || final.rows[key])) assert.deepEqual(final.rows[key], row, key)
  }
  for (const doc of Object.values(b.resources)) {
    const row = final.rows[doc.key]
    assert.equal(row.physical, doc.physical, doc.key)
    assert.equal(row.outputs.id, doc.id, doc.key)
    assert.deepEqual(row.inputs, doc.props, doc.key)
    assert.equal(row.pending, null, doc.key)
  }
  for (const [key, events] of Object.entries(Object.groupBy(writes.filter(w => w.kind !== "effect"), w => w.key))) {
    if (id === "5") {
      assert.deepEqual(events.map(e => e.kind), ["delete"], key)
      continue
    }
    const [create, retry] = events
    assert.equal(create.kind, "create", key)
    const address = [create.account, create.region, create.type, create.physical].join("/")
    const doc = b.resources[address]
    assert.equal(doc.version, events.length, key)
    if (!retry) continue
    assert.deepEqual(events, [create, { ...create, kind: "update" }], key)
    const intent = killed.rows[key].pending
    assert.equal(intent.op, "create", key)
    assert.equal(intent.physical, doc.physical, key)
    assert.deepEqual(intent.inputs, doc.props, key)
    // An in-flight request may reach the fake after the kill snapshot.
    if (a.resources[address]) assert.deepEqual({ ...a.resources[address], version: 2 }, doc, key)
    else inFlight.push(key)
    replayed.push(key)
  }
  assert.deepEqual(b.data.effectReceipts ?? [], [])
  assert.equal(writes.filter(w => w.kind === (id === "5" ? "delete" : "create")).length,
    id === "5" ? Object.keys(fixture.resources).length - want.live : want.live)
  const effects = writes.filter(w => w.kind === "effect").map(w => w.key)
  const left = Object.keys(final.rows).filter(k => final.rows[k].pending)
  assert.deepEqual(left, id === "2" ? ["fake.ecs.Service:jobs"] : [])
  assert.equal(Object.keys(final.rows).length, want.rows)
  if (id === "2") {
    assert.deepEqual(state(snapshots[1]), killed)
    assert.deepEqual(cloud(snapshots[1]), a)
  }
  if (id === "3") {
    for (const i of [1, 2]) assert.equal(result(i).outcome, "converged")
    assert.deepEqual(result(2).applied, [])
    assert.deepEqual(JSON.parse(commands[3].stdout).summary, { create: 0, update: 0, replace: 0, delete: 0, cuts: 0 })
    assert.deepEqual(state(snapshots[2]), final)
    assert.deepEqual(final.outputs, { subnets: 96 })
    assert.deepEqual(final, state(snapshots[1]))
    assert.deepEqual(b.log, cloud(snapshots[1]).log)
  }
  if (id === "5") assert.deepEqual(Object.keys(final.rows), ["fake.s3.Bucket:site/assets"])
  console.log(JSON.stringify({ host, id: "10-" + id, pending, replayed, inFlight, effects, writes: counts(writes),
    reads: snapshots.map((d, i) => cloud(d).stats.reads - (i ? cloud(snapshots[i-1]) : fixture).stats.reads),
    rows: Object.keys(final.rows).length, left }))
  if (effects.length !== want.effects.length || effects[0] !== want.effects[0]) {
    console.error(`10-${id}: expected ${JSON.stringify(want.effects)}, saw ${JSON.stringify(effects)}`)
    process.exitCode = 1
  }
}
