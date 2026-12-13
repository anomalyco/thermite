// Zones: a zone as a resource, one setting of a zone, the one thing a zone-level resource names, and the reads
// that find one.

import { coded, typed } from "./api.js"
import { camel, declaredBy, equal, like, plain, rekey, snake } from "./shape.js"

// 1061: the name is a zone already, of this account or of another. 1099: the name is not a domain anyone has
// registered, or it is a name under one.
const ZONE_CODES = { 1061: "cloudflare.zones.ZoneExists", 1099: "cloudflare.zones.NotRegistered" }

// The zone a resource is declared in, which has to be one of the instance's account. A token often reaches more
// than one account, and a zone ID is all a DNS record or a route names: without this check a wrong ID would put a
// record in an account the instance never named.
export async function zoneOf(api, zoneId) {
  if (typeof zoneId !== "string" || !/^[0-9a-f]{32}$/.test(zoneId)) {
    throw typed("cloudflare.NotFound", JSON.stringify(zoneId) + " is not a zone ID: read one with zones.getZone({ name }).id")
  }
  // Cloudflare answers 403 and the code 9109 for a zone that doesn't exist, as for one the token doesn't reach.
  const zone = await api.request("GET", "/zones/" + zoneId, { missing: true, codes: { 9109: "cloudflare.NotFound" } })
  if (zone === null) throw typed("cloudflare.NotFound", "there is no zone " + zoneId)
  const owner = zone.account === undefined ? undefined : zone.account.id
  if (owner !== api.account) {
    throw typed(
      "cloudflare.WrongAccount",
      "the zone " + zone.name + " (" + zoneId + ") is in account " + owner + ", and this instance works in account " + api.account,
    )
  }
  return zone
}

// The same, for a read and a delete: a zone that is gone is null, and what was in it is gone with it.
export async function zoneIfThere(api, zoneId) {
  try {
    return await zoneOf(api, zoneId)
  } catch (error) {
    if (error.tag !== "cloudflare.NotFound") throw error
    return null
  }
}

// A physical ID of something in a zone: the zone's ID and its own, as "<zone ID>/<ID>". It is what Terraform
// imports such a resource by.
export const inZone = (zoneId, id) => zoneId + "/" + id

export function zoneParts(physical, what) {
  const at = String(physical).indexOf("/")
  if (at <= 0 || at === physical.length - 1) {
    throw typed("cloudflare.InvalidRequest", "the ID of " + what + " is <zone ID>/<ID>, and this one is " + JSON.stringify(physical))
  }
  return [physical.slice(0, at), physical.slice(at + 1)]
}

// zones.getZone and zones.findZone: a zone of the instance's account, by its name. A zone of that name in another
// account is not found.
export async function zoneByName(api, args) {
  const found = await api.list("/zones", { name: args.name, "account.id": api.account })
  const zone = found.find((candidate) => candidate.name === args.name)
  if (zone === undefined) return null
  return {
    id: zone.id,
    name: zone.name,
    status: zone.status,
    type: zone.type,
    paused: zone.paused === true,
    nameServers: zone.name_servers ?? [],
    accountId: zone.account.id,
  }
}

// ---- cloudflare.zones.Zone: a domain whose DNS Cloudflare hosts ---------------------------------------------------

const zoneOutputs = (zone) => ({ id: zone.id, nameServers: zone.name_servers ?? [], createdOn: zone.created_on ?? null })

// Whether a zone is paused is the one thing of it that changes in place. Left out again, it is not.
async function ensurePaused(api, zone, wanted) {
  if (wanted === undefined || (zone.paused === true) === wanted) return zone
  return api.request("PATCH", "/zones/" + zone.id, { json: { paused: wanted } })
}

// Observe, then ensure (D23). A zone is found again by its name, which an account has once.
async function applyZone(api, { op, props, prior, physical, recovering }) {
  if (op === "update") {
    const live = await zoneIfThere(api, physical)
    if (live === null) throw coded("E_RESOURCE_GONE", "the zone " + props.name + " (" + physical + ") that this update expects no longer exists")
    const wanted = props.paused ?? (prior !== null && prior.inputs.paused !== undefined ? false : undefined)
    return { physical, outputs: zoneOutputs(await ensurePaused(api, live, wanted)) }
  }
  const there = (await api.list("/zones", { name: props.name, "account.id": api.account })).find((zone) => zone.name === props.name)
  if (there !== undefined && !recovering) {
    throw coded(
      "E_OWNED",
      "the account already has the zone " + props.name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + there.id + "\"",
    )
  }
  const made =
    there ??
    (await api.request("POST", "/zones", {
      json: { account: { id: api.account }, name: props.name, ...(props.type === undefined ? {} : { type: props.type }) },
      codes: ZONE_CODES,
    }))
  const zone = await ensurePaused(api, made, props.paused)
  return { physical: zone.id, outputs: zoneOutputs(zone) }
}

async function readZone(api, { physical }) {
  const zone = await zoneIfThere(api, physical)
  if (zone === null) return null
  return { physical, props: { name: zone.name, type: zone.type ?? null, paused: zone.paused === true }, outputs: zoneOutputs(zone) }
}

// Deleting a zone deletes every record and every setting in it.
async function destroyZone(api, { physical }) {
  if ((await zoneIfThere(api, physical)) === null) return
  await api.request("DELETE", "/zones/" + physical, { missing: true })
}

// ---- cloudflare.zones.Setting: one setting of a zone ---------------------------------------------------------------

const settingPath = (zoneId, setting) => "/zones/" + zoneId + "/settings/" + encodeURIComponent(setting)

// A setting's value as the API takes it, and as a program writes it: a structure's fields are respelled, and a
// word such as "on" is what it is.
const toWire = (value) => rekey(value, snake)
const fromWire = (value) => rekey(value, camel)

// Whether what is live is what a program declares: for a structure, in the fields the program names.
const settled = (wanted, live) => equal(like(wanted, live), wanted)

// A setting is always there: taking one over is reading what it is, and making it what the program says. What it
// was is kept, so that deleting the resource puts it back.
async function applySetting(api, { op, props, prior, recovering }) {
  const zone = await zoneOf(api, props.zoneId)
  const path = settingPath(zone.id, props.setting)
  const live = await api.request("GET", path)
  const kept = op === "update" && prior !== null && plain(prior.outputs) ? prior.outputs.initialValue : undefined
  const wanted = toWire(props.value)
  // A create that recovers from a crash and finds the setting already as the program says can't know what it was:
  // the run before changed it. What it was isn't known then (null), and a delete leaves the setting as it is.
  const unknown = op === "create" && recovering === true && settled(wanted, live.value)
  const initial = kept !== undefined ? kept : unknown ? null : fromWire(live.value)
  if (!settled(wanted, live.value)) await api.request("PATCH", path, { json: { value: wanted } })
  return { physical: inZone(zone.id, props.setting), outputs: { initialValue: initial } }
}

async function readSetting(api, input) {
  const [zoneId, setting] = zoneParts(input.physical, "a zone setting")
  // A setting is found by its zone and its name: an adoption that declares another is of another setting, which
  // isn't this one.
  const declared = declaredBy(input)
  for (const [prop, here] of [["zoneId", zoneId], ["setting", setting]]) {
    if (typeof declared[prop] === "string" && declared[prop] !== here) return null
  }
  if ((await zoneIfThere(api, zoneId)) === null) return null
  const live = await api.request("GET", settingPath(zoneId, setting), { missing: true })
  if (live === null) return null
  const value = fromWire(live.value)
  // A setting that is adopted was whatever it was before: nothing live says what, so it isn't known (null), and a
  // delete leaves the setting as it is.
  const kept = plain(input.row) && plain(input.row.outputs) ? input.row.outputs.initialValue : undefined
  return {
    physical: input.physical,
    props: { zoneId, setting, value: declared.value === undefined ? value : like(declared.value, value) },
    outputs: { initialValue: kept === undefined ? null : kept },
  }
}

// Nothing deletes a setting. Deleting the resource makes the setting what it was when the stack took it over.
async function destroySetting(api, { physical, row }) {
  const [zoneId, setting] = zoneParts(physical, "a zone setting")
  const initial = plain(row) && plain(row.outputs) ? row.outputs.initialValue : undefined
  if (initial === undefined || initial === null) return
  if ((await zoneIfThere(api, zoneId)) === null) return
  const live = await api.request("GET", settingPath(zoneId, setting), { missing: true })
  const wanted = toWire(initial)
  if (live === null || settled(wanted, live.value)) return
  await api.request("PATCH", settingPath(zoneId, setting), { json: { value: wanted } })
}

// zones.getSetting: one setting of a zone, as it is.
export async function settingOf(api, args) {
  const zone = await zoneOf(api, args.zoneId)
  const live = await api.request("GET", settingPath(zone.id, args.setting), { missing: true })
  if (live === null) return null
  return { id: live.id, value: fromWire(live.value), editable: live.editable !== false }
}

export const zone = { apply: applyZone, read: readZone, destroy: destroyZone }
export const setting = { apply: applySetting, read: readSetting, destroy: destroySetting }