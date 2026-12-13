// The reads the factory generated (scripts/factory): one function for every one of them, from the data the factory
// wrote under "driver" in each read's entry of types.json. A read is of a type the factory generated, and its data is
// that type's (where it is read and listed, how it answers, which errors mean nothing is there) with what the read
// adds, or of what Latitude.sh only reads (plans, regions, operating systems), from the description alone:
//
//   many       whether the read is of a list ("find<Types>"), or of one item ("get<Type>", "find<Type>")
//   args       argument -> { param }, a parameter of the path, or { query }, a filter of the list
//   fields     result field -> { field, tree } of the item, { own: true } for its ID, or { arg } for an argument
//   consistency  how long the type's reads lag behind its writes: a get* that finds nothing tries again for that long
//
// A read finds nothing as null: the engine makes that an error for a get* and the answer for a find*. A read that
// fails is an error, never a null.

import { shared } from "./generic.js"

const { fill, fromWire, readItem, parseOp } = shared

// The values of the path's parameters that the arguments give.
function placed(driver, args) {
  const values = {}
  for (const [arg, how] of Object.entries(driver.args)) {
    if (how.param !== undefined && args[arg] !== undefined && args[arg] !== null) values[how.param] = args[arg]
  }
  return values
}

// An item as the read's result: the fields the read declares, in the program's spelling.
function resultOf(driver, item, own, args) {
  const out = {}
  for (const [name, from] of Object.entries(driver.fields)) {
    let value
    if (from.own === true) value = own
    else if (from.arg !== undefined) value = args[from.arg]
    else value = fromWire(item?.[from.field], from.tree)
    out[name] = value === undefined ? null : value
  }
  return out
}

async function one(api, def, args, insists) {
  const driver = def.driver
  const values = placed(driver, args)
  // The read as the type's driver data says it, its fields as the type's props, without the type's outputs: a read
  // seals nothing.
  const as = { driver: { ...driver, props: driver.fields, outputs: {} }, outputs: {} }
  const until = Date.now() + (insists ? driver.consistency ?? 0 : 0)
  let item
  for (let pause = 250; ; pause = Math.min(pause * 2, 2_000)) {
    item = await readItem(api, as, values)
    if (item !== null || Date.now() + pause > until) break
    await time.sleep(pause)
  }
  if (item === null) return null
  return resultOf(driver, item, driver.own === null ? null : String(values[driver.own]), args)
}

async function many(api, def, args) {
  const driver = def.driver
  const values = placed(driver, args)
  const query = {}
  for (const [arg, how] of Object.entries(driver.args)) {
    if (how.query !== undefined && args[arg] !== undefined && args[arg] !== null) query[how.query] = args[arg]
  }
  const items = await api.list(fill(api, parseOp(driver.ops.list).path, values), query, { codes: driver.errors ?? {} })
  return items.map((item) => resultOf(driver, item, driver.idField === null ? null : item?.[driver.idField] ?? null, args))
}

export async function query(api, input) {
  const def = input.def
  if (def.driver.many === true) return many(api, def, input.args ?? {})
  return one(api, def, input.args ?? {}, String(input.read).split(".").pop().startsWith("get"))
}
