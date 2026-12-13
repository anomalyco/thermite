// plan(): pure, and run for every declaration in every pass, also during an apply. It says what the schemas can't by
// themselves:
//
// - A property deep inside a prop that CloudFormation can't change in place (a create-only path such as
//   rules/*/prefix) replaces the resource when it changes, though the prop around it changes in place otherwise.
// - A replace of a resource whose name the program fixes, or whose ID is made of props that stay, deletes the old one
//   first: two resources of one name or ID can't exist at once.
//
// The data is lib/plandata.js, written by the factory from CloudFormation's schemas. A prop that isn't known yet is a
// marker here, and what depends on it is decided in the pass of the apply that knows it.

import { PLAN } from "./lib/plandata.js"
import { marker, plain, same } from "./lib/shape.js"

// The values at a path of names, with "*" for every item of a list.
function at(value, parts) {
  if (parts.length === 0) return [value]
  if (value === undefined || value === null || marker(value)) return [undefined]
  const [first, ...rest] = parts
  if (first === "*") return Array.isArray(value) ? value.flatMap((item) => at(item, rest)) : [undefined]
  return plain(value) ? at(value[first], rest) : [undefined]
}

const known = (value) => !(plain(value) && marker(value))

function changedAt(before, after, path) {
  const parts = path.split("/")
  const old = at(before[parts[0]], parts.slice(1))
  const now = at(after[parts[0]], parts.slice(1))
  if (!now.every(known) || !old.every(known)) return false
  return !same(old, now)
}

export function plan({ type, prior, props }) {
  const data = PLAN[type]
  if (data === undefined) return {}
  const out = {}
  // A name the program gives is known at plan, as the output of the same name.
  if (data.name !== undefined && typeof props[data.name] === "string") out.outputs = { [data.name]: props[data.name] }
  if (prior === null) return out
  const replacing = [...new Set((data.replaceAt ?? []).filter((path) => changedAt(prior.inputs, props, path)).map((path) => path.split("/")[0]))]
  if (replacing.length > 0) out.replace = replacing
  const name = data.name
  const forcing = [...(data.replace ?? []), ...replacing]
  const forced = forcing.some((prop) => known(props[prop]) && !same(prior.inputs[prop], props[prop]))
  if (name !== undefined && typeof props[name] === "string" && prior.inputs[name] === props[name] && forced) out.order = "destroy-first"
  // An ID made of props that stay (an object's bucket and key): the one that replaces it would have the same ID.
  if (data.id !== undefined && forced && data.id.every((prop) => known(props[prop]) && same(prior.inputs[prop], props[prop]))) out.order = "destroy-first"
  return out
}
