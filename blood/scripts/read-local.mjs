import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Observe the same state or saved plan as a pre-journal binary.
function materialize(root, head) {
  if (head?.journal !== 1 && head?.planFormat !== 1) return head
  assert.match(head.generation, /^[a-f0-9]{32}$/)
  function object(kind, digest) {
    assert.match(digest, /^[a-f0-9]{64}$/)
    const bytes = readFileSync(join(root, ".thermite/journal", head.generation, kind, digest + ".json"))
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest)
    return JSON.parse(bytes)
  }

  function unpack(value) {
    if (!value || typeof value !== "object") return value
    if (Object.keys(value).length === 1) {
      if (Object.hasOwn(value, "$$blob")) return object("blobs", value.$$blob)
      if (Object.hasOwn(value, "$$tree")) return unpack(object("blobs", value.$$tree))
      // Decode children of an escaped literal without interpreting its own tag.
      if (Object.hasOwn(value, "$$inline")) value = value.$$inline
    }
    for (const key of Object.keys(value)) value[key] = unpack(value[key])
    return value
  }

  if (head.planFormat === 1) return unpack(head.body)
  const state = object("snapshots", head.snapshot)
  const records = head.deltas.map(digest => object("journal", digest))
  if (head.active) records.push(head.active)
  for (const { base, delta } of records) {
    assert.equal(base, state.serial)
    assert.ok(delta.set.serial > base)
    for (const key of delta.remove) delete state[key]
    for (const key of delta.deleteRows) delete state.rows[key]
    Object.assign(state, delta.set)
    state.rows = { ...state.rows, ...delta.rows }
  }
  assert.equal(state.serial, head.serial)
  delete state.useGenerations
  // Row keys are opaque, and State.json emits them in byte order.
  for (const key of Object.keys(state)) if (key !== "rows") state[key] = unpack(state[key])
  const keys = Object.keys(state.rows).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  state.rows = Object.fromEntries(keys.map(key => {
    const row = state.rows[key]
    assert.equal(row.key, key)
    for (const field of Object.keys(row)) if (field !== "key") row[field] = unpack(row[field])
    return [key, row]
  }))
  return state
}

export function readLocal(root, file) {
  return materialize(root, JSON.parse(readFileSync(join(root, file), "utf8")))
}

// Strict parity also observes malformed fixtures and the exact bytes of legacy files.
export function readLocalText(root, file) {
  const text = readFileSync(join(root, file), "utf8")
  if (!/^\.thermite\/(state|plans)\/.*\.json(\.bak)?$/.test(file)) return text
  let head
  try { head = JSON.parse(text) } catch { return text }
  const value = materialize(root, head)
  return value === head ? text : JSON.stringify(value, null, 2)
}
