// The reads the factory generated (scripts/factory): one function for every one of them, from the data the factory
// wrote under "driver" in each read's entry of types.json. A read is of a type the factory generated, and its data is
// that type's driver data (where it is read and listed, how it answers, which errors mean nothing is there) with what
// the read adds:
//
//   many       whether the read is of a list ("find<Types>"), or of one item ("get<Type>", "find<Type>")
//   args       argument -> { param }, a parameter of the path, or { query }, a filter of the list
//   fields     result field -> { field, tree } of the item, { own: true } for its ID, or { arg } for an argument
//   paging     { page, perPage, max, cursor }: the list's parameters that page it, as its description names them
//   consistency  how long the type's reads lag behind its writes: a get* that finds nothing tries again for that long,
//              as something a get* names is there by what the program says
//
// A read finds nothing as null: the engine makes that an error for a get* and the answer for a find*. A read that
// fails is an error, never a null.

import { shared } from "./generic.js"

const { fill, fromWire, readItem, parseOp } = shared

// The most pages one list is read to.
const MAX_PAGES = 100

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

// The items of an answer of a list: the list itself, or the one list a record holds (a bucket list's "buckets").
function itemsOf(result) {
  if (Array.isArray(result)) return result
  if (result !== null && typeof result === "object") {
    const lists = Object.values(result).filter(Array.isArray)
    if (lists.length === 1) return lists[0]
  }
  return []
}

async function many(api, def, args) {
  const driver = def.driver
  const values = placed(driver, args)
  const query = {}
  for (const [arg, how] of Object.entries(driver.args)) {
    if (how.query !== undefined && args[arg] !== undefined && args[arg] !== null) query[how.query] = args[arg]
  }
  // A list that isn't the account's own, as the zones are, is of the instance's account unless the program says.
  if (Object.values(driver.args).some((how) => how.query === "account.id") && query["account.id"] === undefined) query["account.id"] = api.account
  const path = fill(api, parseOp(driver.ops.list).path, values)
  const paging = driver.paging ?? {}
  const all = []
  let cursor = null
  for (let page = 1; page <= MAX_PAGES; page++) {
    const asked = { ...query }
    if (paging.page !== undefined) asked[paging.page] = page
    if (paging.perPage !== undefined) asked[paging.perPage] = paging.max
    if (paging.cursor !== undefined && cursor !== null) asked[paging.cursor] = cursor
    const { result, info } = await api.envelope("GET", path, { query: asked, codes: driver.errors ?? {} })
    const items = itemsOf(result)
    all.push(...items)
    const next = info?.cursors?.after ?? info?.cursor ?? null
    if (paging.cursor !== undefined && typeof next === "string" && next !== "" && next !== cursor) {
      cursor = next
      continue
    }
    if (paging.page === undefined || items.length === 0) break
    const pages = info?.total_pages ?? (info?.total_count === undefined || paging.max === undefined ? undefined : Math.ceil(info.total_count / paging.max))
    if (pages === undefined ? paging.max === undefined || items.length < paging.max : page >= pages) break
  }
  return all.map((item) => resultOf(driver, item, driver.idField === null ? null : item?.[driver.idField] ?? null, args))
}

export async function query(api, input) {
  const def = input.def
  if (def.driver.many === true) return many(api, def, input.args ?? {})
  return one(api, def, input.args ?? {}, String(input.read).split(".").pop().startsWith("get"))
}
