import assert from "node:assert/strict"
import test from "node:test"
import { grade } from "./grade.mjs"

test("changes is exact; changesInclude permits other changes but checks action order", () => {
  const ran = { result: { changes: [{ key: "db", actions: ["create", "delete"] }, { key: "site", actions: ["update"] }] } }
  const check = expect => grade({ run: "plan", expect }, ran, {})
  const db = { db: ["create", "delete"] }
  assert.deepEqual(check({ changesInclude: db }), [])
  assert.equal(check({ changes: db }).length, 1)
  assert.equal(check({ changesInclude: { db: ["delete", "create"] } }).length, 1)
  assert.deepEqual(check({ changes: { ...db, site: "update" } }), [])
})

test("loose locations still check the file, diagnostic codes, and cut kind", () => {
  const ran = { result: { diagnostics: [{ code: "E_TYPE", at: "a.js:5" }], cuts: [{ kind: "if", at: "a.js:7" }] } }
  const expect = { at: "a.js:9", diagnostics: ["E_TYPE"], cut: { kind: "if", at: "a.js:11" } }
  const step = { run: "plan", expect }
  assert.equal(grade(step, ran, {}, false).length, 2)
  assert.deepEqual(grade(step, ran, {}, true), [])
  expect.at = "b.js:5"
  expect.diagnostics = []
  expect.cut.kind = "switch"
  assert.equal(grade(step, ran, {}, true).length, 3)
})

test("marker expectations cannot be satisfied by literal output or plaintext", () => {
  const step = { run: "plan", expect: { outputs: { id: "$pending", key: "$secret" } } }
  const check = outputs => grade(step, { result: { outputs } }, {})
  assert.equal(check({ id: "$pending", key: "$secret" }).length, 2)
  assert.equal(check({ id: { $pending: [] }, key: "plaintext" }).length, 1)
  assert.deepEqual(check({ id: { $pending: [] }, key: { $sealed: "value" } }), [])
})

test("a matching deploy count does not excuse non-convergence or unknown expectations", () => {
  const step = { run: "deploy", expect: { applies: 1, typo: 1 } }
  const errors = grade(step, { result: { outcome: "incomplete" } }, { applies: 1 })
  assert.equal(errors.length, 2)
  assert.match(errors.join("\n"), /typo/)
  assert.match(errors.join("\n"), /converged/)
})
