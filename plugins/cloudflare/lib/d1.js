// cloudflare.d1.Database: a D1 database.

import { coded } from "./api.js"
import { camel, declaredBy, like, rekey, snake } from "./shape.js"
import { FIELDS } from "./spec.js"

const WIRE = FIELDS["cloudflare.d1.Database"]

const pathOf = (api, id) => api.inAccount("/d1/database" + (id === undefined ? "" : "/" + id))

function outputs(database) {
  const out = {}
  for (const [output, wire] of Object.entries(WIRE.outputs)) out[output] = database[wire] ?? null
  return out
}

// Observe, then ensure (D23). A database is found again by its name, which an account has once.
async function apply(api, { op, props, prior, physical, recovering }) {
  if (op === "update") {
    const live = await api.request("GET", pathOf(api, physical), { missing: true })
    if (live === null) throw coded("E_RESOURCE_GONE", "the D1 database " + physical + " that this update expects no longer exists")
    // Read replication is the one thing of a database that changes in place. Left out again, it goes off.
    const wanted = props.readReplication ?? (prior !== null && prior.inputs.readReplication !== undefined ? { mode: "disabled" } : undefined)
    if (wanted !== undefined) {
      await api.request("PATCH", pathOf(api, physical), { json: { read_replication: rekey(wanted, snake) } })
    }
    return { physical, outputs: outputs(live) }
  }
  const name = props.name ?? physical
  const there = (await api.list(pathOf(api), { name })).find((database) => database.name === name)
  if (there !== undefined && !recovering) {
    throw coded(
      "E_OWNED",
      "the account already has a D1 database named " + name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + there.uuid + "\", or give this database another name",
    )
  }
  const body = { name }
  for (const [prop, wire] of Object.entries(WIRE.props)) {
    if (prop !== "name" && props[prop] !== undefined) body[wire] = rekey(props[prop], snake)
  }
  const database = there ?? (await api.request("POST", pathOf(api), { json: body }))
  return { physical: database.uuid, outputs: outputs(database) }
}

async function read(api, input) {
  const physical = input.physical
  const database = await api.request("GET", pathOf(api, physical), { missing: true })
  if (database === null) return null
  const declared = declaredBy(input)
  const replication = rekey(database.read_replication ?? { mode: "disabled" }, camel)
  const props = {
    name: database.name,
    jurisdiction: database.jurisdiction ?? null,
    readReplication: declared.readReplication === undefined ? replication : like(declared.readReplication, replication),
  }
  // Where a database's primary is was a hint when it was made, and a database never moves: for a row the hint is
  // what it was. A database that is adopted has the region it runs in.
  if (input.row !== undefined) {
    if (input.row.inputs.primaryLocationHint !== undefined) props.primaryLocationHint = input.row.inputs.primaryLocationHint
  } else if (typeof database.running_in_region === "string") props.primaryLocationHint = database.running_in_region.toLowerCase()
  return { physical, props, outputs: outputs(database) }
}

// Deleting a database deletes its data.
async function destroy(api, { physical }) {
  await api.request("DELETE", pathOf(api, physical), { missing: true })
}

export const database = { apply, read, destroy }
