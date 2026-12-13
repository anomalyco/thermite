// The types the factory generated (scripts/factory): one driver for every one of them, from the data the factory
// wrote under "driver" in each type's entry of types.json. What a resource needs beyond that data is a patch to
// the generated layer, written in factory/latitude/patches, and never handling here for one resource. It is the
// Cloudflare plugin's generic driver, made for Latitude.sh's API: JSON:API bodies and answers, the resource's type
// named in each body, lists paged by page[number] and page[size], and items Latitude.sh reads only in their list.
//
// The data says:
//   kind       "collection": posted to a collection, its ID chosen by Latitude.sh.
//              "upsert": put where the program names it, and deleted there. "setting": always there, only changed,
//              and put back to what it was when the resource is deleted.
//   ops        "METHOD /path" of create, read, update, delete and list.
//   own        the path parameter that is the item's own ID, for a collection.
//   idField    the field of an answer that holds that ID.
//   named      the ID is the name the program gives (or thermite chooses), not one Latitude.sh picks.
//   resourceType  the type a JSON:API body names its resource by ({ data: { type: "servers", ... } }), and
//              updateType the one an update's body names, where that is another.
//   name       the prop thermite fills with the name it chose, when the program leaves it out.
//   identity   { fields, query }: what a create looks for in the list, to find what an interrupted run made or what
//              somebody else made: wire fields, "config.url" for one inside another, or { item, body } for a field
//              the list holds at another path than the body. Without one, a create that recovers looks in the
//              list for the item that is what it makes, by what the program declares.
//   unrecoverable  why a create that recovers can't find what the run before made: it never looks.
//   pageSize   how many items a page of the list holds at most, where that is fewer than the client asks for.
//   props      prop -> { param } for a path parameter, or { field, tree, writeOnly, default, codec } for a field of the
//              body, codec "base64" where the API takes and gives the bytes of the program's text as base64;
//              writeOnlyFields: the paths inside its value that a read never reports, a secret of a structure.
//   outputs    output -> the field of the item, "$own" for the ID, "$initial" for a setting's value before.
//   body       "json". errors: an error code of Latitude.sh's answer -> tag.
//   updateFields  the fields an update is sent, when it takes fewer than a create. updateChanged: an update is sent
//              only the fields whose props changed.
//   waiter     { field, ready, failed, timeoutMs }: what a create or an update waits for.
//   consistency  how long a read may say the item isn't there while it is, or lag behind a write.
//   normalize  prop -> how Latitude.sh respells a value, so that a read gives the program's spelling back.
//   bodyShape  { root }: one prop's value is the whole body, as a repository's topics are { names }.
//   answer     { first }: an answer is a list, and the item its first; { missingWhen: { field, values } }: an answer
//              whose field is one of those values means nothing is there; { fromList }: Latitude.sh has no read of
//              one item, and the item is the one of the list whose ID is the item path's own parameter (a tag); {
//              missing }: the answers of a read that mean nothing is there. An error an error patch tags
//              latitude.NotFound means a read finds nothing too.
//   idFrom     "list": a create answers without the item's ID, which the list has once the create is done.
//   bodies     operation -> what its request carries, for one that names its item in its body: "{param}" is the
//              value of that parameter of the item's path.
//   fieldReads field -> "GET /path": a field the item's read doesn't hold, read at a path of its own.
//
// Every change observes, then ensures (D23): a create that already happened is found and not repeated, something
// that exists and isn't this stack's is left alone (E_OWNED), and an update whose resource is gone says so
// (E_RESOURCE_GONE).

import { coded, flat, typed } from "./api.js"
import { declaredBy, like, marker, plain } from "./shape.js"

// No path parameter is the instance's: an API key is of one team.
const SCOPE = []

const parseOp = (text) => ({ method: text.slice(0, text.indexOf(" ")), path: text.slice(text.indexOf(" ") + 1) })

function opOf(driver, name) {
  const text = driver.ops[name]
  return text === undefined ? null : parseOp(text)
}

const params = (path) => [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])

// A value respelled for the wire, by its tree.
function toWire(value, tree) {
  if (tree === undefined || tree === 0 || value === null || value === undefined) return value
  if (Array.isArray(value)) return tree.l === undefined ? value : value.map((item) => toWire(item, tree.l))
  if (!plain(value) || marker(value)) return value
  const out = {}
  for (const key of Object.keys(value)) {
    if (tree.m !== undefined) out[key] = toWire(value[key], tree.m)
    else if (tree.o !== undefined && tree.o[key] !== undefined) out[tree.o[key][0]] = toWire(value[key], tree.o[key][1])
    else out[key] = value[key]
  }
  return out
}

// A value of the wire respelled as a program writes it.
function fromWire(value, tree) {
  if (tree === undefined || tree === 0 || value === null || value === undefined) return value
  if (Array.isArray(value)) return tree.l === undefined ? value : value.map((item) => fromWire(item, tree.l))
  if (!plain(value)) return value
  const back = {}
  for (const [key, [wire, inner]] of Object.entries(tree.o ?? {})) back[wire] = [key, inner]
  const out = {}
  for (const key of Object.keys(value)) {
    if (tree.m !== undefined) out[key] = fromWire(value[key], tree.m)
    else if (back[key] !== undefined) out[back[key][0]] = fromWire(value[key], back[key][1])
    else out[key] = value[key]
  }
  return out
}

// The parameters of the item path, in order: what a physical ID is made of.
function placesOf(driver) {
  return params(opOf(driver, "read").path).filter((param) => !SCOPE.includes(param))
}

// The values of the item path's parameters, from a physical ID. The last takes the rest of it: an ID of its own
// may hold a "/".
function fromPhysical(driver, physical) {
  const places = placesOf(driver)
  const parts = String(physical).split("/")
  const values = {}
  places.forEach((param, at) => {
    values[param] = at === places.length - 1 ? parts.slice(at).join("/") : parts[at]
  })
  return values
}

function physicalOf(driver, values) {
  const places = placesOf(driver)
  return places.length === 0 ? "team" : places.map((param) => values[param]).join("/")
}

function fill(api, path, values) {
  return path.replace(/\{([^}]+)\}/g, (_, param) => {
    const value = values[param]
    if (value === undefined || value === null) throw new Error("the latitude plugin can't fill " + param + " of " + path + ": a patch of the generated layer is missing")
    return encodeURIComponent(String(value))
  })
}

// A request's body from its template: a "{param}" in it is the value of that parameter.
function filledIn(value, values) {
  if (Array.isArray(value)) return value.map((item) => filledIn(item, values))
  if (plain(value)) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, filledIn(inner, values)]))
  if (typeof value !== "string") return value
  const whole = /^\{([^}]+)\}$/.exec(value)
  if (whole !== null) return values[whole[1]]
  return value.replace(/\{([^}]+)\}/g, (_, param) => String(values[param]))
}

// The values of the path parameters that props give.
function placed(driver, props) {
  const values = {}
  for (const [prop, wire] of Object.entries(driver.props)) {
    if (wire.param !== undefined && props[prop] !== undefined) values[wire.param] = props[prop]
  }
  return values
}

// What a request's body holds: every declared prop that is a field, under its wire name. The name thermite chose
// stands in for a name the program leaves out. A prop the program stopped declaring goes back to its default,
// where the data has one.
function bodyOf(driver, props, chosen, before = {}) {
  const body = {}
  for (const [prop, wire] of Object.entries(driver.props)) {
    if (wire.field === undefined) continue
    let value = props[prop]
    if (value === undefined && prop === driver.name && chosen !== undefined) value = chosen
    if (value === undefined && before[prop] !== undefined && wire.default !== undefined) value = wire.default
    if (value !== undefined) body[wire.field] = wire.codec === "base64" && typeof value === "string" ? toBase64(value) : toWire(value, wire.tree)
  }
  return body
}

// Text as the base64 of its bytes, and back, for a field whose codec is "base64".
function toBase64(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.slice(at, at + 8192))
  return btoa(binary)
}

function fromBase64(text) {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(String(text).replace(/\s/g, "")), (char) => char.charCodeAt(0)))
  } catch (error) {
    // Not base64: what is there is what the API has, as it is.
    return text
  }
}

function sealed(def) {
  const paths = []
  for (const [output, field] of Object.entries(def.driver.outputs)) {
    if (def.outputs[output]?.secret === true && !field.startsWith("$")) paths.push("$.data.attributes." + field)
  }
  return paths
}

function options(def, extra = {}) {
  const seal = sealed(def)
  return { codes: def.driver.errors ?? {}, ...(seal.length === 0 ? {} : { seal }), ...extra }
}

// A request with its body as the type sends it: the fields as the attributes of a JSON:API resource, of the type the
// description names, and for an update with the item's own ID beside them.
function sendBody(driver, body, own) {
  const type = own === undefined ? driver.resourceType : driver.updateType ?? driver.resourceType
  return { json: { data: { ...(type === undefined ? {} : { type }), ...(own === undefined || own === null ? {} : { id: String(own) }), attributes: body } } }
}

function outputsOf(def, item, own, initial, prior) {
  const outputs = {}
  for (const [output, field] of Object.entries(def.driver.outputs)) {
    let value = field === "$own" ? own : field === "$initial" ? initial : item?.[field]
    // A secret Latitude.sh shows once, when the resource is made, stays what it was.
    if ((value === undefined || value === null) && def.outputs[output]?.secret === true && prior?.outputs?.[output] !== undefined) value = prior.outputs[output]
    outputs[output] = value === undefined ? null : value
  }
  return outputs
}

// An answer as the item it is about: the resource its data holds, flat, or the first of a list of them.
function itemOf(driver, answer) {
  if (answer === null || answer === undefined || !plain(answer)) return answer ?? null
  const data = answer.data
  if (Array.isArray(data)) return data.length === 0 ? null : flat(data[0])
  if (plain(data)) return flat(data)
  return null
}

// Whether an item a read found is one that a patch says means nothing is there: one of its values, or one whose field
// says so (missingWhen).
const absent = (driver, answer) =>
  (driver.answer?.missing ?? []).some((value) => JSON.stringify(value) === JSON.stringify(answer)) ||
  (driver.answer?.missingWhen !== undefined && plain(answer) && driver.answer.missingWhen.values.includes(answer[driver.answer.missingWhen.field]))

// The fields of an item that are read at paths of their own.
async function fieldsRead(api, def, values, item) {
  const reads = def.driver.fieldReads
  if (reads === undefined || item === null) return item
  const out = { ...item }
  for (const [field, text] of Object.entries(reads)) out[field] = await api.request("GET", fill(api, parseOp(text).path, values), options(def, { missing: true }))
  return out
}

async function readItem(api, def, values) {
  const driver = def.driver
  // Latitude.sh has no read of one of these: the item is the one of the list whose ID is the path's own parameter.
  if (driver.answer?.fromList === true) {
    const list = opOf(driver, "list")
    const { [driver.own]: own, ...rest } = values
    let items
    try {
      items = await api.list(fill(api, list.path, rest), {}, options(def))
    } catch (error) {
      // What the list is of is gone, and so is its item.
      if (error.tag === "latitude.NotFound") return null
      throw error
    }
    const found = items.find((item) => String(item?.[driver.idField]) === String(own)) ?? null
    return found === null || absent(driver, found) ? null : found
  }
  const path = fill(api, opOf(driver, "read").path, values)
  let answer
  try {
    answer = await api.request("GET", path, options(def, { missing: true }))
  } catch (error) {
    // An error a patch says means that nothing is there.
    if (error.tag === "latitude.NotFound") return null
    throw error
  }
  if (answer === null) return null
  const item = itemOf(driver, answer)
  if (item === null || absent(driver, item)) return null
  return fieldsRead(api, def, values, item)
}

// A write's answer, as it is: Latitude.sh answers a write with the item, or with nothing.
const finished = async (api, def, values, answer) => answer

// The item right after a create or an update. Where the data says Latitude.sh makes it readable a moment later, a
// read that finds nothing is tried again for that long.
async function readAfter(api, def, values) {
  const until = Date.now() + (def.driver.consistency ?? 0)
  for (let pause = 250; ; pause = Math.min(pause * 2, 2_000)) {
    const item = await readItem(api, def, values)
    if (item !== null || Date.now() + pause > until) return item
    await time.sleep(pause)
  }
}

// What a field of an item is, as the program spells it: respelled by its tree. A field the create takes as a reference
// to something else, by its ID or its slug, which a read answers with the thing itself (driver.references: a server's
// project, plan and operating system), is the program's reference where it names that thing, and its ID otherwise.
function liveField(driver, prop, wire, item, declared) {
  const value = wire.codec === "base64" && typeof item?.[wire.field] === "string" ? fromBase64(item[wire.field]) : fromWire(item?.[wire.field], wire.tree)
  if ((driver.references ?? []).includes(wire.field) && plain(value)) {
    const names = [value.id, value.slug].filter((each) => each !== undefined && each !== null).map(String)
    if (typeof declared === "string" && (names.includes(declared) || names.map((each) => each.toLowerCase()).includes(declared.toLowerCase()))) return declared
    return value.id ?? value.slug ?? null
  }
  return value
}

// What is live of a prop as the program declared it where a read can't see: the paths inside the value that the
// API never reports keep the declared value.
function seen(wire, declared, live) {
  if (wire.writeOnlyFields === undefined || !plain(declared) || !plain(live)) return live
  const out = structuredClone(live)
  for (const path of wire.writeOnlyFields) {
    const steps = path.split(".")
    let from = declared
    let into = out
    for (const step of steps.slice(0, -1)) {
      from = plain(from) ? from[step] : undefined
      if (!plain(into[step])) into[step] = {}
      into = into[step]
    }
    const last = steps[steps.length - 1]
    if (plain(from) && from[last] !== undefined) into[last] = from[last]
  }
  return out
}

// Whether what is live shows what was written: every field of the body that a read reports.
function shows(driver, item, props) {
  for (const [prop, wire] of Object.entries(driver.props)) {
    if (wire.field === undefined || wire.writeOnly === true || props[prop] === undefined) continue
    const live = seen(wire, props[prop], liveField(driver, prop, wire, item, props[prop]))
    if (JSON.stringify(like(props[prop], live)) !== JSON.stringify(props[prop])) return false
  }
  return true
}

// The item once a read shows what a write wrote. Where Latitude.sh's reads lag behind its writes (consistency), an
// apply waits for them to catch up, so that what comes next, a refresh most of all, reads what was written.
async function caughtUp(api, def, values, item, props) {
  const driver = def.driver
  if (driver.consistency === undefined || item === null || shows(driver, item, props)) return item
  const until = Date.now() + driver.consistency
  let current = item
  for (let pause = 500; Date.now() + pause <= until; pause = Math.min(pause * 2, 4_000)) {
    await time.sleep(pause)
    current = (await readItem(api, def, values)) ?? current
    if (shows(driver, current, props)) return current
  }
  return current
}

// What a create or an update waits for, when the data says.
async function settled(api, def, values, item) {
  const waiter = def.driver.waiter
  if (waiter === undefined) return item
  const until = Date.now() + (waiter.timeoutMs ?? 600_000)
  let current = item
  for (let pause = 500; ; pause = Math.min(pause * 2, 10_000)) {
    const state = current?.[waiter.field]
    if (waiter.ready.includes(state)) return current
    if ((waiter.failed ?? []).includes(state)) throw typed("latitude.Failed", def.driver.resource + " ended as " + state)
    if (Date.now() > until) throw typed("latitude.Timeout", def.driver.resource + " is still " + state + " after " + waiter.timeoutMs + " ms. Run the command again: it finds what it started and goes on waiting", { transient: true })
    await time.sleep(pause)
    current = (await readItem(api, def, values)) ?? current
  }
}

// A write Latitude.sh refuses with an error that the type's data calls transient, as a write to what was made
// a moment ago is refused, is sent again for as long as the type's reads may lag behind its writes (consistency), or
// for ten seconds.
async function retried(def, send) {
  const transient = new Set((def.errors ?? []).filter((error) => plain(error) && error.transient === true).map((error) => error.tag))
  if (transient.size === 0) return send()
  const until = Date.now() + (def.driver.consistency ?? 10_000)
  for (let pause = 500; ; pause = Math.min(pause * 2, 4_000)) {
    try {
      return await send()
    } catch (error) {
      if (!transient.has(error.tag) || Date.now() + pause > until) throw error
      await time.sleep(pause)
    }
  }
}

const owned = (what, physical) =>
  coded("E_OWNED", what + " already exists, and this stack didn't make it", "adopt it with the option adopt: \"" + physical + "\", or give it another name")

// The value at a field's path in an item or a body: "config.url" is a field inside another.
const fieldAt = (value, path) => path.split(".").reduce((at, step) => (plain(at) ? at[step] : undefined), value)

// Text or a structure tells items apart. A flag or a number alone doesn't.
const telling = (value) => (typeof value === "string" && value !== "") || (Array.isArray(value) && value.length > 0) || (plain(value) && Object.keys(value).length > 0)

// Whether an item is what a create of these props makes, by every prop the program declares that Latitude.sh reports:
// same, whether something that tells items apart was compared, and whether the item lacked a field, as a list's
// items can, for a read of the whole item to tell.
function resembles(driver, item, props) {
  let told = false
  let missing = false
  for (const [prop, wire] of Object.entries(driver.props)) {
    // A secret's handle, and a value that can't be looked into, tell nothing.
    if (wire.field === undefined || wire.writeOnly === true || props[prop] === undefined || marker(props[prop])) continue
    if (item?.[wire.field] === undefined) {
      missing = true
      continue
    }
    const live = seen(wire, props[prop], liveField(driver, prop, wire, item, props[prop]))
    if (JSON.stringify(like(props[prop], live)) !== JSON.stringify(props[prop])) return { same: false }
    if (telling(props[prop])) told = true
  }
  return { same: true, told, missing }
}

// The item a create looks for. A type the program names is looked for by its name, and one with an identity by the
// fields that tell its items apart: one that is there already is somebody else's (E_OWNED), unless the run before
// made it. Any other item of a collection is looked for only by a create that recovers (look.recovering): the item
// of the list that is what the create makes, by every prop the program declares that Latitude.sh reports, so that a
// create a crash interrupted finds what it made instead of making it again. The item a replacement replaces
// (look.old) is never it, and several that can't be told apart are refused, not guessed at.
async function existing(api, def, values, body, props, look = {}) {
  const driver = def.driver
  if (driver.kind === "collection" && driver.named) {
    const own = body[driver.idField] ?? body[driver.props[driver.name]?.field]
    const item = await readItem(api, def, { ...values, [driver.own]: own })
    return item === null ? null : { item, own }
  }
  if (driver.kind !== "collection") {
    const item = await readItem(api, def, values)
    return item === null ? null : { item, own: null }
  }
  const list = opOf(driver, "list")
  const identity = driver.identity ?? null
  if (list === null || (identity === null && (look.recovering !== true || driver.unrecoverable !== undefined))) return null
  const query = {}
  for (const [name, template] of Object.entries(identity?.query ?? {})) query[name] = template.replace(/\{([^}]+)\}/g, (_, field) => fieldAt(body, field))
  const old = look.old === undefined || look.old === null ? null : String(look.old)
  const items = (await api.list(fill(api, list.path, values), query, options(def, driver.pageSize === undefined ? {} : { size: driver.pageSize }))).filter((item) => old === null || String(item?.[driver.idField]) !== old)
  if (identity !== null) {
    // A field is at the same path in the item and in the body, or at a path of each: { item: "user.email", body: "email" }.
    const same = (item, field) => (typeof field === "string" ? JSON.stringify(fieldAt(item, field)) === JSON.stringify(fieldAt(body, field)) : JSON.stringify(fieldAt(item, field.item)) === JSON.stringify(fieldAt(body, field.body)))
    const found = items.find((item) => identity.fields.every((field) => same(item, field)))
    if (found === undefined) return null
    // Lists lag behind deletes as well as creates: what a list shows is there when a read of it finds it, where reads
    // may lag too (consistency).
    const item = await readAfter(api, def, { ...values, [driver.own]: found[driver.idField] })
    return item === null ? null : { item, own: found[driver.idField] }
  }
  const found = []
  for (const item of items) {
    let verdict = resembles(driver, item, props)
    if (!verdict.same) continue
    // What a list shows is there when a read of it finds it, as lists lag behind deletes, and a list may report an
    // item only in part: the read of it is the item.
    const whole = await readAfter(api, def, { ...values, [driver.own]: item[driver.idField] })
    if (whole === null) continue
    if (verdict.missing) verdict = resembles(driver, whole, props)
    if (verdict.same && verdict.told) found.push(whole)
  }
  if (found.length > 1) {
    const ids = found.map((item) => String(item[driver.idField]))
    throw typed(
      "latitude.Conflict",
      driver.resource + ": a run before this one was interrupted creating it, and " + found.length + " items are what it would have made (" + ids.join(", ") +
        "), so which one it made can't be told. Adopt the one this stack made with the option adopt, or delete the others, and run again",
    )
  }
  return found.length === 0 ? null : { item: found[0], own: found[0][driver.idField] }
}

// The ID of what a create made, from the list, for a create that answers without it. The list shows the item once
// the create is done; where its reads lag (consistency), a list that doesn't show it yet is read again.
async function listed(api, def, values, body, props) {
  const until = Date.now() + (def.driver.consistency ?? 10_000)
  for (let pause = 250; ; pause = Math.min(pause * 2, 2_000)) {
    const found = await existing(api, def, values, body, props, { recovering: true })
    if (found !== null || Date.now() + pause > until) return found?.own ?? null
    await time.sleep(pause)
  }
}

// What a create that recovers finds of what the run before made. Latitude.sh's lists may lag behind its creates, for a
// moment or for as long as its reads lag (consistency), so a list that shows nothing yet is read again for that long.
async function recovered(api, def, values, body, props, look) {
  let there = await existing(api, def, values, body, props, look)
  const driver = def.driver
  const findable = driver.kind === "collection" && !driver.named && opOf(driver, "list") !== null && (driver.identity !== null || driver.unrecoverable === undefined)
  const lag = findable && look.recovering === true ? (driver.consistency ?? 5_000) : undefined
  if (lag === undefined) return there
  const until = Date.now() + lag
  for (let pause = 500; there === null && Date.now() + pause <= until; pause = Math.min(pause * 2, 4_000)) {
    await time.sleep(pause)
    there = await existing(api, def, values, body, props, look)
  }
  return there
}

async function create(api, def, input) {
  const { props, physical: chosen, recovering } = input
  const driver = def.driver
  const values = placed(driver, props)
  const body = bodyOf(driver, props, chosen)
  if (driver.kind === "collection" && driver.named) body[driver.idField] ??= body[driver.props[driver.name]?.field]
  // What the program declares, with the name thermite chose where the program leaves it out: what the item is found by.
  const declared = driver.name !== null && driver.name !== undefined && props[driver.name] === undefined && chosen !== undefined ? { ...props, [driver.name]: chosen } : props
  const there = await recovered(api, def, values, body, declared, { recovering: recovering === true, old: input.prior?.outputs?.id })
  if (driver.kind === "setting") {
    // A setting is always there: what it was is kept, for a delete to put back. A create that recovers from a crash
    // and finds the setting already as the program declares it can't know what it was: the run before changed it.
    // Then what it was isn't known (null), and a delete leaves the setting as it is.
    const before = there === null ? {} : there.item
    let initial = {}
    for (const field of Object.keys(body)) initial[field] = before[field] ?? null
    if (recovering && there !== null && shows(driver, there.item, props)) initial = null
    const op = opOf(driver, "create")
    await finished(api, def, values, await retried(def, async () => api.request(op.method, fill(api, op.path, values), { ...options(def), ...sendBody(driver, body) })))
    const item = await caughtUp(api, def, values, await settled(api, def, values, await readAfter(api, def, values)), props)
    return { physical: physicalOf(driver, values), outputs: outputsOf(def, item, null, initial, null) }
  }
  if (there !== null) {
    const ownValues = driver.kind === "collection" ? { ...values, [driver.own]: there.own } : values
    if (!recovering) throw owned(driver.resource + " " + physicalOf(driver, ownValues), physicalOf(driver, ownValues))
    // What the run before made is taken over: left as it is where it is what the program says, since an update that
    // sends what it needn't can fail where the create didn't, and made what the program says where it isn't.
    if (shows(driver, there.item, declared)) {
      const item = (await readItem(api, def, ownValues)) ?? there.item
      return { physical: physicalOf(driver, ownValues), outputs: outputsOf(def, item, driver.kind === "collection" ? String(there.own) : null, null, null) }
    }
    return update(api, def, { ...input, physical: physicalOf(driver, ownValues), prior: null })
  }
  const op = opOf(driver, "create")
  const made = itemOf(driver, await finished(api, def, values, await retried(def, async () => api.request(op.method, fill(api, op.path, values), { ...options(def), ...sendBody(driver, body) }))))
  if (driver.kind !== "collection") {
    const item = await caughtUp(api, def, values, await settled(api, def, values, (await readAfter(api, def, values)) ?? made), props)
    return { physical: physicalOf(driver, values), outputs: outputsOf(def, item, null, null, { outputs: outputsOf(def, made, null, null, null) }) }
  }
  let own = driver.named ? body[driver.idField] : made?.[driver.idField]
  // A create that answers without the ID: the list has the item once the create is done.
  if ((own === undefined || own === null) && driver.idFrom === "list") own = await listed(api, def, values, body, props)
  if (own === undefined || own === null) {
    throw new Error("Latitude.sh answered the create of " + driver.resource + " without " + driver.idField + ": the factory's id patch for it is missing")
  }
  const ownValues = { ...values, [driver.own]: own }
  const item = await caughtUp(api, def, ownValues, await settled(api, def, ownValues, (await readAfter(api, def, ownValues)) ?? made), props)
  return { physical: physicalOf(driver, ownValues), outputs: outputsOf(def, { ...made, ...item }, String(own), null, { outputs: outputsOf(def, made, String(own), null, null) }) }
}

async function update(api, def, input) {
  const { props, prior, physical } = input
  const driver = def.driver
  const values = { ...fromPhysical(driver, physical), ...placed(driver, props) }
  const live = await readAfter(api, def, values)
  if (live === null) throw coded("E_RESOURCE_GONE", "the " + driver.resource + " " + physical + " that this update expects no longer exists")
  // A setting or an upsert without an update of its own is changed the way it is made.
  const op = opOf(driver, "update") ?? (driver.kind === "collection" ? null : opOf(driver, "create"))
  let item = live
  if (op !== null) {
    // A name the program leaves out is the one the resource has.
    const chosen = driver.name === null ? undefined : live[driver.props[driver.name]?.field]
    let body = bodyOf(driver, props, chosen, prior?.inputs ?? {})
    // An update is sent the fields it takes, when it takes fewer than a create, and only what changed, where the
    // data says so.
    if (driver.updateFields !== undefined && opOf(driver, "update") !== null) body = Object.fromEntries(Object.entries(body).filter(([field]) => driver.updateFields.includes(field)))
    if (driver.updateChanged === true && opOf(driver, "update") !== null) {
      const before = prior?.inputs ?? {}
      const moved = new Set(Object.entries(driver.props).filter(([prop, wire]) => wire.field !== undefined && JSON.stringify(props[prop] ?? null) !== JSON.stringify(before[prop] ?? null)).map(([, wire]) => wire.field))
      body = Object.fromEntries(Object.entries(body).filter(([field]) => moved.has(field)))
    }
    const own = driver.kind === "collection" ? values[driver.own] : undefined
    const changed = itemOf(driver, await finished(api, def, values, await retried(def, async () => api.request(op.method, fill(api, op.path, values), { ...options(def), ...sendBody(driver, body, opOf(driver, "update") !== null ? own : undefined) }))))
    item = await caughtUp(api, def, values, await settled(api, def, values, (await readAfter(api, def, values)) ?? changed), props)
  }
  const own = driver.kind === "collection" ? values[driver.own] : null
  const initial = driver.kind === "setting" ? prior?.outputs?.initialValue ?? null : null
  return { physical, outputs: outputsOf(def, item, own, initial, prior) }
}

async function apply(api, input) {
  const def = input.def
  if (input.op === "update") return update(api, def, input)
  return create(api, def, input)
}

const sameText = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase().replace(/\.$/, "") === b.toLowerCase().replace(/\.$/, "")

// What is live, in the shape of the type's props and outputs, or null when it is gone.
async function read(api, input) {
  const def = input.def
  const driver = def.driver
  const values = fromPhysical(driver, input.physical)
  const declared = declaredBy(input)
  // What isn't of a collection is found by its path alone: an adoption that declares another path is of another one,
  // which isn't this one.
  if (driver.kind !== "collection") {
    for (const [prop, wire] of Object.entries(driver.props)) {
      if (wire.param !== undefined && typeof declared[prop] === "string" && values[wire.param] !== undefined && declared[prop] !== String(values[wire.param])) return null
    }
  }
  // Where Latitude.sh's reads lag behind its writes, one that finds nothing is tried again before the resource is
  // taken for gone.
  const item = await readAfter(api, def, values)
  if (item === null) return null
  const names = Object.keys(declared).length > 0 ? Object.keys(declared) : Object.keys(driver.props)
  const props = {}
  for (const prop of names) {
    const wire = driver.props[prop]
    if (wire === undefined) continue
    if (wire.param !== undefined) {
      props[prop] = values[wire.param] ?? declared[prop]
      continue
    }
    if (wire.writeOnly === true) {
      if (declared[prop] !== undefined) props[prop] = declared[prop]
      continue
    }
    const live = liveField(driver, prop, wire, item, declared[prop])
    if (live === undefined && declared[prop] === undefined) continue
    let value = declared[prop] === undefined ? live : like(declared[prop], seen(wire, declared[prop], live))
    const respelled = driver.normalize?.[prop]
    if (respelled === "as-declared" && declared[prop] !== undefined) value = declared[prop]
    if ((respelled === "lowercase" || respelled === "no-trailing-dot") && sameText(declared[prop], value)) value = declared[prop]
    if (respelled === "sorted" && Array.isArray(value) && Array.isArray(declared[prop]) && JSON.stringify([...value].sort()) === JSON.stringify([...declared[prop]].sort())) value = declared[prop]
    props[prop] = value === undefined ? null : value
  }
  const own = driver.kind === "collection" ? values[driver.own] : null
  // What a setting was when the stack took it over, from the row. An adoption has none: nothing live says what the
  // setting was before, so it isn't known (null), and a delete leaves the setting as it is.
  const initial = driver.kind === "setting" ? input.row?.outputs?.initialValue ?? null : null
  return { physical: input.physical, props, outputs: outputsOf(def, item, own, initial, input.row) }
}

async function destroy(api, input) {
  const def = input.def
  const driver = def.driver
  const values = fromPhysical(driver, input.physical)
  // A row whose create never got as far as Latitude.sh has a physical ID that names no item: nothing is there to delete.
  if (placesOf(driver).some((param) => values[param] === undefined || values[param] === "")) return
  if (driver.kind === "setting") {
    // A setting is put back to what it was when the stack took it over.
    const initial = input.row?.outputs?.initialValue
    if (!plain(initial)) return
    const op = opOf(driver, "update") ?? opOf(driver, "create")
    const body = Object.fromEntries(Object.entries(initial).filter(([, value]) => value !== null))
    if (Object.keys(body).length > 0) await api.request(op.method, fill(api, op.path, values), { ...options(def), ...sendBody(driver, body, null) })
    return
  }
  const op = opOf(driver, "delete")
  if (op === null) return
  // A delete that names its item in its body, as a list item's does.
  const carried = driver.bodies?.delete === undefined ? {} : { json: filledIn(driver.bodies.delete, values) }
  try {
    await finished(api, def, values, await api.request(op.method, fill(api, op.path, values), options(def, { missing: true, ...carried })))
  } catch (error) {
    // A delete of what is gone already is done. Where Latitude.sh answers one with an error of its own, a 400 or
    // even a 500, where a 404 is meant: a read that finds nothing there says so.
    if (error.tag === "latitude.NotFound") return
    if ((await readItem(api, def, values).catch(() => undefined)) === null) return
    throw error
  }
}

export const generic = { apply, read, destroy }

// What the generated reads (lib/reads.js) share with the types: where a path's parameters go, how a value is spelled
// on the wire, and how one item is read.
export const shared = { fill, fromWire, readItem, parseOp }