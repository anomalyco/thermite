// The plugin's reads: what a program asks AWS during a plan, and the plan pins. Each resolves with its record, or
// with null when nothing is there: the engine makes that an error for a get* and the answer for a find*.
//
// A read's data in types.json (driver) is one operation of its service's model, compiled by the factory as a type's
// are (scripts/factory/providers/aws/reads.mjs), and its "call": the members of its input as expressions over the
// read's arguments (lib/generic.js's language), where the record is in the answer ("at"; "one" when it is a list of
// one, "newest" to take the newest by a field, "sort" to order a list), and the record's fields ("result"). A read
// of a secret store has its secret fields sealed by the host before the driver sees them.

import { requestOf, walkPath } from "./generic.js"
import { invoke } from "./smithy.js"

async function generated(api, args, input) {
  const driver = input.def.driver
  const call = driver.call
  const ctx = { props: args, id: [], out: {}, region: api.region, account: api.account }
  let answer = {}
  if (call.op !== undefined) {
    try {
      answer = await invoke(api, driver.service, driver.ops[call.op], driver.shapes, requestOf(call, ctx, driver), call.seal === undefined ? {} : { seal: call.seal })
    } catch (error) {
      if (error.tag === "aws.NotFound" || (driver.missing ?? []).includes(error.awsCode)) return null
      throw error
    }
  }
  let at = call.at === undefined ? answer : walkPath(answer, call.at, ctx)
  if (Array.isArray(at) && call.sort !== undefined) at = [...at].sort((a, b) => String(a?.[call.sort] ?? "").localeCompare(String(b?.[call.sort] ?? "")))
  if (Array.isArray(at) && call.newest !== undefined) at = [...at].sort((a, b) => String(b?.[call.newest] ?? "").localeCompare(String(a?.[call.newest] ?? "")))[0] ?? null
  if (Array.isArray(at) && call.one === true) {
    if (at.length > 1) throw Object.assign(new Error(input.read + " found " + at.length + ": narrow it with an id or filters"), { tag: "aws.InvalidRequest" })
    at = at[0] ?? null
  }
  if (at === undefined || at === null) return null
  const out = {}
  for (const [field, path] of Object.entries(call.result ?? {})) {
    const value = walkPath(at, path, ctx)
    out[field] = value === undefined ? null : value
  }
  return out
}

// The function of a read: the generated one, for a read whose data names its operation.
export function readOf(input) {
  return input.def?.driver?.call !== undefined ? generated : undefined
}
