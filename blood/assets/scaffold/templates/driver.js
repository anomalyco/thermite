// The driver: asynchronous JavaScript over the standard library. The engine calls apply to create or update, read
// for refresh and adopt, destroy to delete, and query for the plugin's reads.
//
// Written by "thermite plugin new" from the API's description. Every type is handled the same way, from the
// operations its data names (types.json, "driver"): the path a resource is made at, read at, changed at and deleted
// at. Where a type needs more than that, write it here.

import { coded, request } from "./lib/api.js"

const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// A path with its parameters filled in.
function fill(path, values) {
  return path.replace(/\{([^}]+)\}/g, (_, name) => encodeURIComponent(String(values[name])))
}

// Whether a prop says where a resource is and is no field of it: a parameter of the path.
const places = (ops, name) => ops.params.includes(name) || (ops.upsert && name === ops.id.param)

// What a request's body holds: the props that are fields of the resource.
function bodyOf(ops, props) {
  const body = {}
  for (const name of Object.keys(props)) {
    if (!places(ops, name)) body[name] = props[name]
  }
  return body
}

// What is live, cut down to what a declaration names: a field the program doesn't declare isn't managed, at any
// depth. A field the API doesn't give back, as one it only ever takes, is what the program declares.
function like(declared, live) {
  if (live === undefined) return declared
  if (!plain(declared) || !plain(live)) return live
  const out = {}
  for (const name of Object.keys(declared)) out[name] = like(declared[name], live[name])
  return out
}

function outputsOf(def, live) {
  const outputs = {}
  for (const name of Object.keys(def.outputs)) outputs[name] = live[name] ?? null
  return outputs
}

const itemPath = (ops, where, physical) => fill(ops.read.path, { ...where, [ops.id.param]: physical })

// One call of an operation: what the API answers with, out of the field it wraps its answers in when it does.
async function call(ops, config, method, path, options) {
  const answer = await request(config, method, path, options)
  return answer === null || typeof ops.envelope !== "string" ? answer : answer[ops.envelope] ?? null
}

// Observe, then ensure: an update reads the resource before it changes it, and a create looks for what an
// interrupted run may have made.
export async function apply({ op, def, props, physical, recovering, config }) {
  const ops = def.driver
  if (op === "update") {
    const live = await call(ops, config, "GET", itemPath(ops, props, physical), { missing: true })
    if (live === null) throw coded("E_RESOURCE_GONE", "the resource " + physical + " that this update expects no longer exists")
    if (ops.update === undefined) return { physical, outputs: outputsOf(def, live) }
    const changed = await call(ops, config, ops.update.method, fill(ops.update.path, { ...props, [ops.id.param]: physical }), { json: bodyOf(ops, props) })
    return { physical, outputs: outputsOf(def, { ...live, ...(changed ?? {}) }) }
  }
  if (ops.upsert) {
    // The program names the resource. One that is there and that this stack didn't make is somebody else's.
    const name = String(props[ops.id.param])
    const live = await call(ops, config, "GET", itemPath(ops, props, name), { missing: true })
    if (live !== null && !recovering) {
      throw coded("E_OWNED", name + " already exists, and this stack didn't make it", "adopt it with the option adopt: \"" + name + "\", or give this one another name")
    }
    const made = await call(ops, config, ops.create.method, fill(ops.create.path, props), { json: bodyOf(ops, props) })
    return { physical: name, outputs: outputsOf(def, { ...(live ?? {}), ...(made ?? {}) }) }
  }
  // The API names the resource. After a run that was interrupted, one that holds what the program declares is the
  // one that run made.
  const wanted = bodyOf(ops, props)
  if (recovering && ops.list !== undefined) {
    const listed = await call(ops, config, "GET", fill(ops.list.path, props))
    const same = (item) => Object.keys(wanted).every((name) => typeof wanted[name] === "object" || item[name] === wanted[name])
    const found = (Array.isArray(listed) ? listed : []).find(same)
    if (found !== undefined) return { physical: String(found[ops.id.field]), outputs: outputsOf(def, found) }
  }
  const made = (await call(ops, config, ops.create.method, fill(ops.create.path, props), { json: wanted })) ?? {}
  return { physical: String(made[ops.id.field]), outputs: outputsOf(def, made) }
}

// What is live, in the shape of the type's props and outputs, or null when the resource is gone. A refresh passes
// the row and an adopt the declared props: what says where the resource is, and which of its fields the program
// manages. A parameter of the path is what the program declares, since the resource was found there; the name of
// one the program names is the ID it was read by, which an adoption may declare otherwise.
export async function read({ def, physical, row, props, config }) {
  const ops = def.driver
  const declared = row !== undefined ? row.inputs : props ?? {}
  const live = await call(ops, config, "GET", itemPath(ops, declared, physical), { missing: true })
  if (live === null) return null
  const found = {}
  for (const name of Object.keys(declared)) {
    if (ops.upsert && name === ops.id.param) found[name] = String(declared[name]) === physical ? declared[name] : physical
    else found[name] = places(ops, name) ? declared[name] : like(declared[name], live[name])
  }
  return { physical, props: found, outputs: outputsOf(def, live) }
}

export async function destroy({ def, physical, row, config }) {
  const ops = def.driver
  if (ops.delete === undefined) return
  await request(config, "DELETE", fill(ops.delete.path, { ...row.inputs, [ops.id.param]: physical }), { missing: true })
}

// Every read of this plugin: a GET of one resource by the parameters of its path. Null when nothing is there,
// which a find hands to the program and a get makes an error.
export async function query({ def, args, config }) {
  return call(def.driver, config, "GET", fill(def.driver.read.path, args), { missing: true })
}
