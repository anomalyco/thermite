// node --test blood/acceptance/backend*.test.mjs
import assert from "node:assert/strict"
import { createDecipheriv, createHash, createHmac } from "node:crypto"
import { existsSync } from "node:fs"
import test from "node:test"
import { bucket, dev, fixture, other, value } from "./backend-fake.mjs"

const app = ["--dir", "app"]
const db = ["--dir", "db"]
const prod = ["--stage", "prod"]
const mac = (key, data) => createHmac("sha256", key).update(data).digest()
const fingerprint = (bytes, text) => "fp:" + mac(mac(bytes, "thermite fingerprint v1"), text).toString("hex").slice(0, 12)

const rootPath = fake => [...fake.objects.keys()].find(key => key.endsWith("/state/_root/dev.json"))
const readHead = fake => JSON.parse(fake.objects.get(rootPath(fake)).body)
const pathOf = call => decodeURIComponent(call.url.pathname).slice(`/${bucket}/`.length)

function replaceHead(fake, head) {
  const key = rootPath(fake)
  const url = new URL(`http://localhost/${bucket}/${key}`)
  const body = Buffer.from(JSON.stringify(head))
  assert.equal(fake.s3("PUT", url, { "if-match": fake.objects.get(key).etag }, body).status, 200)
  return body
}

async function remote(t) {
  const { fake, checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  await a.cmd("stage", "new", "dev")
  const fp = await a.set(value, ...dev)
  return { fake, a, fp, fresh: () => checkout(a) }
}

async function spill(a, blob = false) {
  a.write("thermite.js", `const file = thermite.plugin("thermite:file", {})
const script = "/*" + "x".repeat(20480) + "*/export default {}"
file.File("script", { path: "worker.js", content: script })
return { id: "script", token: thermite.secret("token")${blob ? ', payload: "x".repeat(71680)' : ""} }
`)
  await a.cmd("lock")
}

// Independently authenticate the actual stored output using the KMS-issued bytes.
function checkOutput(fake, id, field, bytes, text) {
  const { context } = [...fake.keys.values()].find(k => k.bytes === bytes)
  const generation = context["thermite:generation"]
  const head = [...fake.objects].filter(([key]) => key.includes("/state/"))
    .map(([, obj]) => JSON.parse(obj.body)).find(doc => doc.generation === generation)
  assert.equal(head.journal, 1)
  assert.ok(!("rows" in head || "outputs" in head))
  const read = (kind, digest) => {
    const key = `prefix/${head.projectId}/journal/${generation}/${kind}/${digest}.json`
    return JSON.parse(fake.objects.get(key).body)
  }
  // Read only committed references. A superseded or orphaned delta is not evidence.
  let { serial, outputs } = read("snapshots", head.snapshot)
  assert.ok(head.deltas.length <= 7)
  const pieces = head.deltas.map(digest => read("journal", digest))
  if (head.active !== null) pieces.push(head.active)
  for (const { base, delta } of pieces) {
    assert.equal(base, serial)
    assert.ok(delta.set.serial > base)
    serial = delta.set.serial
    outputs = delta.set.outputs ?? outputs
  }
  assert.equal(serial, head.serial)
  assert.equal(outputs.id, id)
  const sealed = outputs[field]
  assert.equal(sealed.fingerprint, fingerprint(bytes, text))
  assert.match(sealed.$sealed, /^sealed:v1:[0-9a-f]{24}:[0-9a-f]+$/)
  const [, , nonce, data] = sealed.$sealed.split(":")
  const cipher = Buffer.from(data, "hex")
  const decipher = createDecipheriv("chacha20-poly1305", mac(bytes, "thermite seal v1"), Buffer.from(nonce, "hex"), { authTagLength: 16 })
  decipher.setAAD(Buffer.from("thermite sealed value v1"))
  decipher.setAuthTag(cipher.subarray(-16))
  assert.ok(Buffer.concat([decipher.update(cipher.subarray(0, -16)), decipher.final()]).equals(Buffer.from(text)))
}

test("remote lifecycle survives independent homes; no-op preserves serial and sealed output", async t => {
  const { fake, checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  await a.cmd("stage", "new", "dev")
  const fp = await a.set(value, ...dev)
  const b = checkout(a)
  assert.deepEqual((await b.cmd("stage", "ls")).stages, ["dev"])
  assert.ok(fake.calls.some(c => c.url.searchParams.get("list-type") === "2"))
  const plan = await b.cmd("plan", ...dev)
  assert.equal(plan.summary.create, 1)
  const [, saved] = [...fake.objects].find(([key]) => key.includes("/plans/"))
  const envelope = JSON.parse(saved.body)
  assert.equal(envelope.planFormat, 1)
  assert.equal(envelope.body.plan, plan.plan)
  assert.deepEqual(envelope.body.changes, plan.changes)
  const initial = readHead(fake)
  const start = fake.calls.length
  await b.cmd("apply", ...dev, "--plan", plan.plan)
  const head = readHead(fake)
  assert.equal(head.snapshot, initial.snapshot)
  assert.deepEqual(head.deltas, [])
  assert.equal(head.active.base, initial.active?.base ?? initial.serial)
  assert.ok(head.serial > head.active.base + 1)
  assert.ok(!fake.calls.slice(start).some(c => c.method === "PUT" && pathOf(c).includes("/journal/")))
  const state = await a.cmd("status", ...dev)
  assert.equal(state.resources, 1)
  assert.match(state.outputs.id, /^[0-9a-f]{24}$/)
  assert.equal(state.outputs.token.fingerprint, fp)
  assert.match(state.outputs.token.$secret, /^stack:/)
  assert.equal(fake.keys.size, 1)
  checkOutput(fake, state.outputs.id, "token", [...fake.keys.values()][0].bytes, value)
  assert.equal(await b.set(value, ...dev), fp)
  assert.deepEqual((await b.cmd("refresh", ...dev, "--check")).drift, [])
  const fresh = checkout(a)
  assert.deepEqual((await fresh.cmd("plan", ...dev)).changes, [])
  const again = await fresh.cmd("apply", ...dev)
  assert.deepEqual(again.applied, [])
  assert.equal(again.serial, state.serial)
  assert.deepEqual((await b.cmd("status", ...dev)).outputs, state.outputs)
  await fresh.cmd("destroy", ...dev)
  assert.equal((await a.cmd("status", ...dev)).resources, 0)
  await b.cmd("stage", "rm", "dev")
  assert.deepEqual((await a.cmd("stage", "ls")).stages, [])
  assert.ok(fake.calls.some(c => c.method === "DELETE"))
  assert.ok(fake.calls.some(c => c.method === "PUT" && c.headers["if-none-match"] === "*"))
})

test("denied reads, failed unwrap and conflicting secret writes never replace the stored value", async t => {
  const { fake, checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  await a.cmd("stage", "new", "dev")
  const fp = await a.set(value, ...dev)
  const snapshot = new Map(fake.objects)
  for (const [flag, status] of [["denyS3", 403], ["denyDecrypt", 400], ["conflict", 412]]) {
    fake[flag] = true
    const start = fake.calls.length
    const b = checkout(a)
    if (flag === "conflict") await b.run(["secret", "set", "token", ...dev], other, 1)
    else {
      const { diagnostics } = await b.run(["plan", ...dev], "", 1)
      assert.ok(!["E_STAGE_UNKNOWN", "E_SECRET_MISSING"].includes(diagnostics[0].code))
    }
    const calls = fake.calls.slice(start)
    assert.ok(calls.some(c => c.status === status), flag)
    assert.ok(!calls.some(c => c.target === "TrentService.GenerateDataKey"))
    assert.deepEqual(fake.objects, snapshot)
    fake[flag] = false
  }
  const plan = await a.cmd("plan", ...dev)
  await a.cmd("apply", ...dev, "--plan", plan.plan)
  assert.equal((await a.cmd("status", ...dev)).outputs.token.fingerprint, fp)
  const pinned = await a.cmd("plan", ...dev)
  assert.notEqual(await checkout(a).set(other, ...dev), fp)
  const stale = await a.run(["apply", ...dev, "--plan", pinned.plan], "", 1)
  assert.ok(["E_PLAN_STALE", "E_SECRET_ROTATED"].includes(stale.diagnostics[0].code))
})

for (const sealed of [false, true]) {
  test(`a failed result ${sealed ? "segment" : "head"} PUT leaves the published intent recoverable in another home`, async t => {
    const { fake, a, fp, fresh } = await remote(t)
    if (sealed) await spill(a)
    const resource = sealed ? "file.File:script" : "random.Id:id"
    const path = rootPath(fake)
    const prefix = `/journal/${readHead(fake).generation}/journal/`
    // Reject the result, allowing the intent and subsequent lease release.
    fake.denyPut = (key, body) => {
      if (sealed ? !key.includes(prefix) : key !== path) return false
      const piece = sealed ? JSON.parse(body) : JSON.parse(body).active
      const row = piece?.delta.rows[resource]
      return row && !row.pending
    }
    const result = await a.run(["apply", ...dev], "", 1)
    assert.equal(result.diagnostics[0].code, "E_STATE")
    fake.denyPut = undefined
    const denied = fake.calls.find(c => c.method === "PUT" && c.status === 403)
    assert.ok(denied)
    const head = readHead(fake)
    let intent
    if (sealed) {
      assert.ok(!fake.objects.has(pathOf(denied)))
      assert.equal(head.active, null)
      assert.equal(head.deltas.length, 1)
      const key = `prefix/${head.projectId}${prefix}${head.deltas[0]}.json`
      intent = JSON.parse(fake.objects.get(key).body)
      assert.equal(JSON.parse(denied.body).base, head.serial)
    } else {
      assert.equal(pathOf(denied), path)
      assert.deepEqual(head.deltas, [])
      intent = head.active
      const candidate = JSON.parse(denied.body)
      assert.equal(candidate.active.base, intent.base)
      assert.ok(candidate.serial > head.serial)
    }
    assert.equal(intent.delta.rows[resource].pending.op, "create")
    assert.equal(intent.delta.set.serial, head.serial)
    const interrupted = await fresh().cmd("status", ...dev)
    assert.equal(interrupted.serial, head.serial)
    assert.equal(interrupted.lock, null)
    assert.deepEqual(interrupted.pending, [resource])
    await fresh().cmd("apply", ...dev)
    const recovered = await fresh().cmd("status", ...dev)
    assert.deepEqual(recovered.pending, [])
    assert.equal(recovered.resources, 1)
    assert.equal(recovered.outputs.token.fingerprint, fp)
    checkOutput(fake, recovered.outputs.id, "token", [...fake.keys.values()][0].bytes, value)
    assert.deepEqual((await fresh().cmd("plan", ...dev)).changes, [])
  })
}

test("a fresh reader rejects an active patch with the wrong base or final serial", async t => {
  const { fake, a, fresh } = await remote(t)
  await a.cmd("apply", ...dev)
  const head = readHead(fake)
  for (const field of ["base", "serial"]) {
    const broken = structuredClone(head)
    if (field === "base") broken.active.base++
    else broken.active.delta.set.serial++
    replaceHead(fake, broken)
    const start = fake.calls.length
    const result = await fresh().run(["status", ...dev], "", 1)
    assert.equal(result.diagnostics[0].code, "E_STATE")
    assert.ok(!fake.calls.slice(start).some(c => ["PUT", "DELETE"].includes(c.method)))
  }
  replaceHead(fake, head)
  assert.equal((await fresh().cmd("status", ...dev)).serial, head.serial)
})

test("a fresh reader rejects missing and digest-mismatched objects without rewriting state", async t => {
  const { fake, a, fresh } = await remote(t)
  await spill(a, true)
  await a.cmd("apply", ...dev)
  const start = fake.calls.length
  const state = await fresh().cmd("status", ...dev)
  assert.equal(state.outputs.payload, "x".repeat(71680))
  const prefix = `/journal/${readHead(fake).generation}/`
  const reads = fake.calls.slice(start).filter(c => c.method === "GET").map(pathOf)
  for (const kind of ["journal", "snapshots", "blobs"]) {
    const key = reads.find(path => path.includes(prefix + kind + "/"))
    assert.ok(key, `cold status did not read ${kind}`)
    const saved = fake.objects.get(key)
    // Whitespace keeps the JSON valid. Only byte integrity can reject it.
    for (const corrupt of [false, true]) {
      if (corrupt) fake.objects.set(key, { ...saved, body: Buffer.concat([saved.body, Buffer.from("\n")]) })
      else fake.objects.delete(key)
      const before = fake.calls.length
      const result = await fresh().run(["status", ...dev], "", 1)
      assert.equal(result.diagnostics[0].code, "E_STATE")
      assert.ok(result.diagnostics[0].message.includes(key.slice(key.indexOf("journal/"))))
      const calls = fake.calls.slice(before)
      assert.ok(calls.some(c => pathOf(c) === key && c.status === (corrupt ? 200 : 404)))
      assert.ok(!calls.some(c => ["PUT", "DELETE"].includes(c.method)))
    }
    fake.objects.set(key, saved)
  }
  assert.deepEqual(await fresh().cmd("status", ...dev), state)
})

test("an interrupted compaction leaves the full delta chain readable until the next publication", async t => {
  const { fake, a, fresh } = await remote(t)
  await spill(a)
  const head = readHead(fake)
  assert.equal(head.active, null)
  // Seed a full chain with multiple checkpoints per sealed segment.
  while (head.deltas.length < 7) {
    const base = head.serial
    head.serial += 3
    const set = { serial: head.serial, outputs: { checkpoint: head.serial } }
    const delta = { set, remove: [], rows: {}, deleteRows: [] }
    const body = Buffer.from(JSON.stringify({ base, delta }))
    const digest = createHash("sha256").update(body).digest("hex")
    const key = `prefix/${head.projectId}/journal/${head.generation}/journal/${digest}.json`
    const url = new URL(`http://localhost/${bucket}/${key}`)
    assert.equal(fake.s3("PUT", url, { "if-none-match": "*" }, body).status, 200)
    head.deltas.push(digest)
  }
  replaceHead(fake, head)
  // Interrupt after the compacted snapshot lands but before its head commits.
  const path = rootPath(fake)
  fake.denyPut = (key, body) => key === path && JSON.parse(body).snapshot !== head.snapshot
  await a.run(["apply", ...dev], "", 1)
  fake.denyPut = undefined
  const rejected = fake.calls.find(c => c.method === "PUT" && c.status === 403 && pathOf(c) === path)
  assert.ok(rejected)
  const candidate = JSON.parse(rejected.body)
  assert.deepEqual(candidate.deltas, [])
  assert.equal(candidate.active, null)
  assert.ok(fake.objects.has(`prefix/${head.projectId}/journal/${head.generation}/snapshots/${candidate.snapshot}.json`))
  assert.deepEqual(readHead(fake).deltas, head.deltas)
  const before = await fresh().cmd("status", ...dev)
  assert.equal(before.serial, head.serial)
  assert.deepEqual(before.outputs, { checkpoint: head.serial })
  assert.deepEqual(before.pending, [])
  await fresh().cmd("apply", ...dev)
  const after = readHead(fake)
  assert.notEqual(after.snapshot, head.snapshot)
  assert.ok(after.deltas.length < 7)
  assert.equal((await fresh().cmd("status", ...dev)).resources, 1)
})

test("a legacy full stage converts on write with its generation and vault intact", async t => {
  const { fake, fp, fresh } = await remote(t)
  const { projectId: project, stack, stage, generation } = readHead(fake)
  const legacy = {
    project, stack, stage, generation, serial: 42, run: null, targets: {}, rows: {},
    outputs: { previous: "legacy" }, uses: {}, useGenerations: {}, lock: null, abort: false,
  }
  const original = replaceHead(fake, legacy)
  for (const key of fake.objects.keys()) if (key.includes(`/journal/${generation}/`)) fake.objects.delete(key)
  const before = await fresh().cmd("status", ...dev)
  assert.equal(before.serial, legacy.serial)
  assert.deepEqual(before.outputs, legacy.outputs)
  assert.deepEqual(fake.objects.get(rootPath(fake)).body, original)
  fake.denyPut = key => key === rootPath(fake)
  await fresh().run(["apply", ...dev], "", 1)
  fake.denyPut = undefined
  assert.deepEqual(fake.objects.get(rootPath(fake)).body, original)
  await fresh().cmd("apply", ...dev)
  const head = readHead(fake)
  assert.equal(head.generation, generation)
  assert.ok(head.serial > legacy.serial)
  assert.ok(!("rows" in head || "outputs" in head))
  assert.ok([...fake.objects.keys()].some(key => key.includes(`/journal/${generation}/snapshots/`)))
  const state = await fresh().cmd("status", ...dev)
  assert.equal(state.serial, head.serial)
  assert.equal(state.outputs.token.fingerprint, fp)
  assert.equal(fake.keys.size, 1)
  checkOutput(fake, state.outputs.id, "token", [...fake.keys.values()][0].bytes, value)
})

test("one lease poll for a ready batch; losing the intent CAS stops every driver", async t => {
  const { fake, a } = await remote(t)
  a.write("thermite.js", `const files = thermite.plugin("thermite:file", {})
files.File("one", {path: "one.txt", content: "one"})
files.File("two", {path: "two.txt", content: "two"})
`)
  await a.cmd("lock")
  const key = rootPath(fake)
  let winner
  fake.beforePut = (path, body) => {
    if (path !== key || !JSON.parse(body).active?.delta.rows?.["file.File:one"]?.pending) return
    fake.beforePut = undefined
    const head = readHead(fake)
    head.lock.holder = "other-process"
    winner = replaceHead(fake, head)
  }
  const start = fake.calls.length
  const result = await a.run(["apply", ...dev], "", 1)
  assert.equal(result.diagnostics[0].code, "E_STATE")
  const calls = fake.calls.slice(start)
  const plan = calls.findIndex(c => c.method === "PUT" && pathOf(c).includes("/plans/"))
  const intent = calls.findIndex(c => pathOf(c) === key && c.status === 412)
  assert.ok(plan >= 0 && intent > plan)
  // One pass poll and one fresh base for the conditional checkpoint.
  assert.equal(calls.slice(plan + 1, intent).filter(c => pathOf(c) === key && c.method === "GET").length, 2)
  assert.deepEqual(fake.objects.get(key).body, winner)
  for (const name of ["one", "two"]) assert.equal(existsSync(`${a.cwd}/${name}.txt`), false)
})

test("a competing lease wins between GET and PUT; apply does not overwrite or retry it", async t => {
  const { fake, a } = await remote(t)
  const key = rootPath(fake)
  const initial = fake.objects.get(key)
  let winner
  fake.beforePut = (path, body) => {
    if (path !== key) return
    fake.beforePut = undefined
    const head = JSON.parse(body)
    head.lock.holder = "other-process"
    winner = replaceHead(fake, head)
  }
  const start = fake.calls.length
  await a.run(["apply", ...dev], "", 1)
  const writes = fake.calls.slice(start).filter(c => c.method === "PUT" && pathOf(c) === key)
  assert.deepEqual(writes.map(c => [c.headers["if-match"], c.status]), [[initial.etag, 412]])
  assert.deepEqual(fake.objects.get(key).body, winner)
})

test("project, stack and stage each bind the wrapped key; swapped envelopes fail closed", async t => {
  const { fake, checkout } = await fixture(t)
  const a = checkout()
  const b = checkout()
  const first = await a.init()
  const second = await b.init()
  assert.notEqual(first, second)
  const identities = [
    [a, first, "app", "dev"], [a, first, "db", "dev"],
    [a, first, "app", "prod"], [b, second, "app", "dev"],
  ]
  const records = []
  for (const [client, project, stack, stage] of identities) {
    const flags = ["--dir", stack, "--stage", stage]
    const before = new Set(fake.keys.keys())
    await client.cmd("stage", "new", stage, "--dir", stack)
    const fp = await client.set(value, ...flags)
    const created = [...fake.keys].filter(([blob]) => !before.has(blob))
    assert.equal(created.length, 1)
    const [[blob, { bytes, context }]] = created
    const binding = Object.values(context).join("/")
    for (const component of [project, stack, stage]) assert.ok(binding.includes(component), `missing ${component} in KMS context`)
    assert.equal(fp, fingerprint(bytes, value))
    const wrapped = Buffer.from(blob, "base64")
    const keys = [...fake.objects].filter(([, { body }]) =>
      body.includes(blob) || body.includes(wrapped) || body.includes(wrapped.toString("hex")))
    assert.equal(keys.length, 1)
    const [[path, envelope]] = keys
    records.push({ path, envelope, fp, context, bytes })
  }
  for (const field of ["path", "fp", "context", "bytes"]) {
    assert.equal(new Set(records.map(record => JSON.stringify(record[field]))).size, 4, field)
  }
  const target = records[0]
  for (const donor of records.slice(1)) {
    fake.objects.set(target.path, donor.envelope)
    const before = new Map(fake.objects)
    const start = fake.calls.length
    await checkout(a).run(["plan", ...dev, ...app], "", 1)
    assert.deepEqual(fake.objects, before)
    for (const call of fake.calls.slice(start).filter(c => c.target === "TrentService.Decrypt")) {
      assert.deepEqual(JSON.parse(call.body).EncryptionContext, target.context)
      assert.equal(call.status, 400)
    }
    fake.objects.set(target.path, target.envelope)
  }
  for (const [i, [client, , stack, stage]] of identities.entries()) {
    const flags = ["--dir", stack, "--stage", stage]
    await client.cmd("apply", ...flags)
    assert.equal((await checkout(client).cmd("status", ...flags)).outputs.token.fingerprint, records[i].fp)
  }
})

test("a consumer opens the producer's secret with its key and seals it under its own key", async t => {
  const { fake, checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  a.write("app/thermite.js", `const db = thermite.outputs("../db", { stage: thermite.stage })
const random = thermite.plugin("thermite:random", {})
return { id: random.Id("app", { byteLength: 12 }).hex, upstream: db.token, mine: thermite.secret("token") }
`)
  await a.cmd("stage", "new", "dev", ...db)
  const producer = await a.set(value, ...dev, ...db)
  await a.cmd("apply", ...dev, ...db)
  await a.cmd("stage", "new", "dev", ...app)
  const consumer = await a.set(other, ...dev, ...app)
  const b = checkout(a)
  const start = fake.calls.length
  await b.cmd("apply", ...dev, ...app)
  const opened = fake.calls.slice(start).filter(c => c.target === "TrentService.Decrypt").map(c => JSON.parse(c.body).CiphertextBlob)
  assert.deepEqual(new Set(opened), new Set(fake.keys.keys()))
  const { outputs } = await a.cmd("status", ...dev, ...app)
  const { bytes } = [...fake.keys.values()].find(k => fingerprint(k.bytes, other) === consumer)
  assert.equal(outputs.mine.fingerprint, consumer)
  assert.notEqual(outputs.upstream.fingerprint, producer)
  checkOutput(fake, outputs.id, "upstream", bytes, value)
  checkOutput(fake, outputs.id, "mine", bytes, other)
  const held = await a.run(["destroy", ...dev, ...db], "", 1)
  assert.equal(held.diagnostics[0].code, "E_HAS_CONSUMERS")
  await a.cmd("destroy", ...dev, ...app)
  await b.cmd("destroy", ...dev, ...db)
})

test("new local secrets are isolated by stack and stage", async t => {
  const { fake, checkout } = await fixture(t, true)
  const a = checkout()
  await a.init()
  await a.cmd("stage", "new", "dev", ...app)
  await a.cmd("stage", "new", "prod", ...app)
  await a.cmd("stage", "new", "dev", ...db)
  const fp = await a.set(value, ...dev, ...app)
  for (const flags of [[...prod, ...app], [...dev, ...db]]) {
    const missing = await a.run(["plan", ...flags], "", 1)
    assert.equal(missing.diagnostics[0].code, "E_SECRET_MISSING")
    await a.set(other, ...flags)
  }
  await a.cmd("apply", ...dev, ...app)
  assert.equal((await a.cmd("status", ...dev, ...app)).outputs.token.fingerprint, fp)
  assert.equal(fake.calls.length, 0)
})

test("a missing envelope never triggers replacement while secrets or sealed state survive", async t => {
  const { fake, checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  await a.cmd("stage", "new", "dev")
  await a.run(["secret", "set", "token"], value, 1)
  assert.equal(fake.keys.size, 0)
  await a.set(value, ...dev)
  await a.cmd("apply", ...dev)
  const find = part => [...fake.objects.keys()].find(key => key.includes(`/${part}/`))
  assert.ok(fake.objects.delete(find("keys")))
  for (const part of [null, "secrets"]) {
    if (part) assert.ok(fake.objects.delete(find(part)))
    const snapshot = new Map(fake.objects)
    const result = await a.run(["secret", "set", "token", ...dev], other, 1)
    assert.equal(result.diagnostics[0].code, "E_STATE_KEY")
    assert.deepEqual(fake.objects, snapshot)
    assert.equal(fake.keys.size, 1)
  }
})

for (const sealed of [false, true]) {
  test(`takeover fences a delayed ${sealed ? "segment" : "inline"} checkpoint and cleanup in a fresh home`, async t => {
    const { fake, a, fresh } = await remote(t)
    if (sealed) await spill(a)
    const initial = readHead(fake)
    const path = rootPath(fake)
    const start = fake.calls.length
    let winner
    fake.beforePut = (key, body) => {
      if (key !== path) return
      const candidate = JSON.parse(body)
      if (sealed ? !candidate.deltas.length : candidate.serial === initial.serial) return
      fake.beforePut = undefined
      const head = readHead(fake)
      head.lock.holder = "other-process"
      winner = replaceHead(fake, head)
    }
    await a.run(["apply", ...dev], "", 1)
    assert.deepEqual(fake.objects.get(path).body, winner)
    const writes = fake.calls.slice(start).filter(c => c.method === "PUT")
    const orphan = writes.find(c => pathOf(c).includes(`/journal/${initial.generation}/journal/`) && c.status === 200)
    const rejected = writes.find(c => pathOf(c) === path && c.status === 412)
    assert.ok(rejected)
    const candidate = JSON.parse(rejected.body)
    if (sealed) {
      assert.ok(orphan)
      assert.ok(writes.indexOf(orphan) < writes.indexOf(rejected))
      assert.ok(fake.objects.has(pathOf(orphan)))
      assert.ok(pathOf(orphan).endsWith(`/${candidate.deltas[0]}.json`))
      assert.equal(candidate.active, null)
    } else {
      assert.equal(orphan, undefined)
      assert.equal(candidate.active.delta.set.serial, candidate.serial)
    }
    const cold = fake.calls.length
    const state = await fresh().cmd("status", ...dev)
    if (sealed) assert.ok(!fake.calls.slice(cold).some(c => pathOf(c) === pathOf(orphan)))
    assert.equal(state.serial, initial.serial)
    assert.equal(state.resources, 0)
    assert.deepEqual(state.pending, [])
    const reply = await fresh().cmd("abort", ...dev)
    assert.equal(reply.holder, "other-process")
    const head = readHead(fake)
    assert.equal(head.abort, true)
    head.lock.expires = 1
    replaceHead(fake, head)
    await fresh().cmd("apply", ...dev)
    const recovered = await fresh().cmd("status", ...dev)
    assert.equal(recovered.resources, 1)
    assert.deepEqual(recovered.pending, [])
    assert.equal(readHead(fake).abort, false)
  })
}

test("a recreated stage cannot inherit the previous vault or saved plans", async t => {
  const { checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  await a.cmd("stage", "new", "dev")
  const fp = await a.set(value, ...dev)
  const plan = await a.cmd("plan", ...dev)
  await a.cmd("stage", "rm", "dev")
  await a.cmd("stage", "new", "dev")
  const missing = await a.run(["plan", ...dev], "", 1)
  assert.equal(missing.diagnostics[0].code, "E_SECRET_MISSING")
  assert.notEqual(await a.set(value, ...dev), fp)
  await a.run(["apply", ...dev, "--plan", plan.plan], "", 1)
  assert.equal((await a.cmd("status", ...dev)).resources, 0)
})

test("a new producer does not inherit the removed producer's consumers", async t => {
  const { checkout } = await fixture(t)
  const a = checkout()
  await a.init()
  a.write("app/thermite.js", `return { token: thermite.outputs("../db", { stage: thermite.stage }).token }`)
  for (const dir of [db, app]) await a.cmd("stage", "new", "dev", ...dir)
  await a.set(value, ...dev, ...db)
  await a.cmd("apply", ...dev, ...db)
  const plan = await a.cmd("plan", ...dev, ...app)
  await a.cmd("apply", ...dev, ...app, "--plan", plan.plan)
  assert.equal((await a.run(["destroy", ...dev, ...db], "", 1)).diagnostics[0].code, "E_HAS_CONSUMERS")
  await a.cmd("stage", "rm", "dev", "--force", ...db)
  await a.cmd("stage", "new", "dev", ...db)
  a.write("db/thermite.js", "return { replacement: true }")
  const next = await a.cmd("plan", ...dev, ...db)
  assert.deepEqual(next.diagnostics, [])
})

test("a second consumer scan reuses only siblings whose exact LIST validator still matches", async t => {
  const { fake, a } = await remote(t)
  await a.cmd("stage", "new", "changed")
  await a.cmd("stage", "new", "same")
  const sibling = suffix => [...fake.objects.keys()].find(k => k.endsWith(`/state/_root/${suffix}.json`))
  const changed = sibling("changed")
  const same = sibling("same")
  const original = readHead(fake)
  const start = fake.calls.length
  fake.beforePut = (key, body) => {
    if (key !== rootPath(fake) || JSON.parse(body).serial === original.serial) return
    fake.beforePut = undefined
    // A separate writer renewed this sibling's lease between scans.
    const current = fake.objects.get(changed)
    const next = { ...JSON.parse(current.body), revision: "c".repeat(32) }
    const url = new URL(`http://localhost/${bucket}/${changed}`)
    const result = fake.s3("PUT", url, { "if-match": current.etag }, Buffer.from(JSON.stringify(next)))
    assert.equal(result.status, 200)
  }
  await a.cmd("apply", ...dev)
  const reads = fake.calls.slice(start).filter(c => c.method === "GET")
  assert.equal(reads.filter(c => pathOf(c) === same).length, 1)
  assert.equal(reads.filter(c => pathOf(c) === changed).length, 2)
})

test("S3 without ?kms= lazily creates one default KMS key per stage and cleans up alias races", async t => {
  const { fake, checkout } = await fixture(t, false, `s3://${bucket}/prefix?region=us-east-1`)
  const a = checkout()
  const projectId = await a.init()
  await a.cmd("stage", "new", "dev")
  await a.cmd("stage", "new", "prod")
  // No KMS calls until a secret is actually stored.
  assert.equal(fake.calls.filter(c => c.service === "kms").length, 0)

  const devAlias = `alias/thermite/${projectId}/dev`
  const prodAlias = `alias/thermite/${projectId}/prod`

  // First secret in dev creates its stage CMK and alias.
  await a.set(value, ...dev)
  assert.ok(fake.aliases.has(devAlias))
  assert.ok(!fake.aliases.has(prodAlias))
  const devArn = fake.aliases.get(devAlias)
  const createsAfterDev = fake.calls.filter(c => c.target === "TrentService.CreateKey").length
  assert.equal(createsAfterDev, 1)

  // Another stack in the same stage reuses the stage CMK.
  await a.cmd("stage", "new", "dev", ...db)
  await a.set(other, ...dev, ...db)
  assert.equal(fake.calls.filter(c => c.target === "TrentService.CreateKey").length, 1)
  assert.equal(fake.aliases.get(devAlias), devArn)

  // First secret in prod with a concurrent alias race schedules deletion of the orphan CMK and uses the winner.
  fake.aliasRace = true
  await a.set(other, ...prod)
  assert.ok(fake.aliases.has(prodAlias))
  const prodArn = fake.aliases.get(prodAlias)
  assert.notEqual(prodArn, devArn)
  assert.equal(fake.scheduledDeletions.length, 1)
  assert.notEqual(fake.scheduledDeletions[0], prodArn)

  // Fresh checkout decrypts each stage with its own default key.
  const b = checkout(a)
  assert.equal((await b.cmd("plan", ...dev)).summary.create, 1)
  assert.equal((await b.cmd("plan", ...prod)).summary.create, 1)
  await b.cmd("apply", ...dev, "--yes")
  await b.cmd("apply", ...prod, "--yes")
  assert.equal((await b.cmd("plan", ...dev)).summary.create, 0)
  assert.equal((await b.cmd("plan", ...prod)).summary.create, 0)
})

test("S3 automatically creates and hardens a missing state bucket on stage new, never on read-only plan", async t => {
  const { fake, checkout } = await fixture(t, false, `s3://${bucket}/prefix?region=us-east-1`)
  fake.bucketExists = false
  const a = checkout()
  await a.init()

  // Read-only plan on a missing bucket must not create it.
  const missing = await a.run(["plan", ...dev], "", 1)
  assert.equal(fake.bucketExists, false)
  assert.match(missing.diagnostics[0].message, /HTTP 404/)

  // stage new bootstraps the bucket with safe defaults.
  await a.cmd("stage", "new", "dev")
  assert.equal(fake.bucketExists, true)
  assert.equal(fake.bucketConfig.locationConstraint, "")
  assert.match(fake.bucketConfig.publicAccessBlock, /<BlockPublicAcls>true<\/BlockPublicAcls>/)
  assert.match(fake.bucketConfig.publicAccessBlock, /<RestrictPublicBuckets>true<\/RestrictPublicBuckets>/)
  assert.match(fake.bucketConfig.versioning, /<Status>Enabled<\/Status>/)
  assert.match(fake.bucketConfig.ownershipControls, /<ObjectOwnership>BucketOwnerEnforced<\/ObjectOwnership>/)
  assert.match(fake.bucketConfig.encryption, /<SSEAlgorithm>AES256<\/SSEAlgorithm>/)

  // Subsequent secret + apply works seamlessly.
  await a.set(value, ...dev)
  await a.cmd("apply", ...dev, "--yes")
  assert.equal((await a.cmd("plan", ...dev)).summary.create, 0)
})

test("S3 bucket auto-bootstrap handles BucketAlreadyOwnedByYou race and fails on BucketAlreadyExists", async t => {
  const { fake, checkout } = await fixture(t, false, `s3://${bucket}/prefix?region=us-east-1`)
  const a = checkout()
  await a.init()

  // Another account owns the bucket name -> fail closed.
  fake.bucketExists = false
  fake.bucketTaken = true
  const taken = await a.run(["stage", "new", "dev"], "", 1)
  assert.match(taken.diagnostics[0].message, /already exists in another AWS account/)

  // Race within the same account -> BucketAlreadyOwnedByYou succeeds and hardens.
  fake.bucketTaken = false
  fake.bucketRace = true
  await a.cmd("stage", "new", "dev")
  assert.equal(fake.bucketExists, true)
  assert.match(fake.bucketConfig.versioning, /<Status>Enabled<\/Status>/)
})
