// cloudflare.dns.Record: one DNS record of a zone.

import { coded } from "./api.js"
import { camel, declaredBy, like, plain, rekey, snake } from "./shape.js"
import { FIELDS, RECORD_KINDS } from "./spec.js"
import { inZone, zoneIfThere, zoneOf, zoneParts } from "./zones.js"

const TYPE = "cloudflare.dns.Record"
const WIRE = FIELDS[TYPE]

// What the API answers when a record can't exist beside one that is there: a CNAME beside an A, the same record
// twice.
const CODES = {
  81053: "cloudflare.dns.RecordExists",
  81054: "cloudflare.dns.RecordExists",
  81057: "cloudflare.dns.RecordExists",
  81058: "cloudflare.dns.RecordExists",
  // The zone's plan gives its records no tags, or fewer than the record has.
  9300: "cloudflare.dns.TagsOverQuota",
}

// What a prop goes back to when the program stops declaring it.
const CLEARED = { ttl: 1, proxied: false, comment: null, tags: [], settings: {} }

// A record's name as the API keeps it: complete, in lower case, without a dot at its end. "@" is the zone itself.
export function fqdn(name, zone) {
  const lower = String(name).toLowerCase().replace(/\.$/, "")
  if (lower === "@" || lower === "" || lower === zone) return zone
  return lower.endsWith("." + zone) ? lower : lower + "." + zone
}

// Whether what a program wrote as a record's content is what the API has. The API lowers the case of a host name
// and drops the dot at its end, and gives a TXT record's text with or without its quotes.
function sameContent(type, declared, live) {
  const tidy = (text) => {
    const trimmed = String(text).trim()
    if (type === "TXT") return trimmed.startsWith("\"") && trimmed.endsWith("\"") ? trimmed.slice(1, -1).replaceAll("\" \"", "") : trimmed
    return trimmed.toLowerCase().replace(/\.$/, "")
  }
  return tidy(declared) === tidy(live)
}

// The request body: what the program declares, and for a prop it stopped declaring, the API's default.
function body(props, prior) {
  const out = {}
  for (const [prop, wire] of Object.entries(WIRE.props)) {
    if (props[prop] !== undefined) out[wire] = prop === "data" || prop === "settings" ? rekey(props[prop], snake) : props[prop]
    else if (prior !== null && prior.inputs[prop] !== undefined && CLEARED[prop] !== undefined) out[wire] = CLEARED[prop]
  }
  return out
}

function outputs(record) {
  const out = {}
  for (const [output, wire] of Object.entries(WIRE.outputs)) out[output] = record[wire] ?? null
  return out
}

// Whether a record that is there is the one a declaration describes: its value, beside its name and type.
function sameRecord(record, props) {
  const kind = RECORD_KINDS[props.type]
  if (kind !== undefined && kind.data !== null) {
    const declared = rekey(props.data ?? {}, snake)
    return JSON.stringify(like(declared, record.data ?? {})) === JSON.stringify(declared)
  }
  return sameContent(props.type, props.content, record.content)
}

// Observe, then ensure (D23).
async function apply(api, { op, props, prior, physical, recovering }) {
  const zone = await zoneOf(api, props.zoneId)
  const name = fqdn(props.name, zone.name)
  if (op === "update") {
    const [zoneId, id] = zoneParts(physical, "a DNS record")
    const path = "/zones/" + zoneId + "/dns_records/" + id
    if ((await api.request("GET", path, { missing: true })) === null) {
      throw coded("E_RESOURCE_GONE", "the " + props.type + " record " + name + " that this update expects no longer exists")
    }
    const record = await api.request("PATCH", path, { json: body(props, prior), codes: CODES })
    return { physical, outputs: outputs(record) }
  }
  // A record is found again by what it says: a zone can hold several of one name and type.
  const path = "/zones/" + zone.id + "/dns_records"
  const there = (await api.list(path, { "name.exact": name, type: props.type })).find((record) => sameRecord(record, props))
  if (there !== undefined && !recovering) {
    throw coded(
      "E_OWNED",
      "the zone " + zone.name + " already has this " + props.type + " record for " + name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + inZone(zone.id, there.id) + "\", or declare a record that says something else",
    )
  }
  const record =
    there === undefined
      ? await api.request("POST", path, { json: body(props, null), codes: CODES })
      : await api.request("PATCH", path + "/" + there.id, { json: body(props, null), codes: CODES })
  return { physical: inZone(zone.id, record.id), outputs: outputs(record) }
}

// What is live, in the shape of the props. A value the API spells its own way comes back as the program wrote it
// when the two mean the same, and a structure is cut to the fields the program declares.
async function read(api, input) {
  const physical = input.physical
  const [zoneId, id] = zoneParts(physical, "a DNS record")
  // A record of a zone that is gone is gone with it.
  const zone = await zoneIfThere(api, zoneId)
  if (zone === null) return null
  const record = await api.request("GET", "/zones/" + zoneId + "/dns_records/" + id, { missing: true })
  if (record === null) return null
  const declared = declaredBy(input)
  const kind = RECORD_KINDS[record.type]
  const props = {
    zoneId,
    type: record.type,
    name: declared.name !== undefined && fqdn(declared.name, zone.name) === record.name ? declared.name : record.name,
    ttl: record.ttl,
    proxied: record.proxied === true,
    comment: record.comment ?? null,
    tags: record.tags ?? [],
  }
  if (kind !== undefined && kind.data !== null) {
    const data = rekey(record.data ?? {}, camel)
    props.data = declared.data === undefined ? data : like(declared.data, data)
  } else {
    const same = declared.content !== undefined && sameContent(record.type, declared.content, record.content)
    props.content = same ? declared.content : record.content
  }
  if (record.priority !== undefined && kind !== undefined && kind.priority) props.priority = record.priority
  const settings = rekey(record.settings ?? {}, camel)
  props.settings = declared.settings === undefined ? settings : like(declared.settings, settings)
  return { physical, props, outputs: outputs(record) }
}

// A record of a zone that is gone is gone with it, also when the zone goes while the record is being deleted.
async function destroy(api, { physical }) {
  const [zoneId, id] = zoneParts(physical, "a DNS record")
  if ((await zoneIfThere(api, zoneId)) === null) return
  try {
    await api.request("DELETE", "/zones/" + zoneId + "/dns_records/" + id, { missing: true })
  } catch (error) {
    if (error.tag === "cloudflare.NotFound") return
    // Cloudflare returns 403/9109 when a zone disappears concurrently; only treat it as gone if the zone itself is gone.
    if (error.tag === "cloudflare.Unauthorized" && (await zoneIfThere(api, zoneId)) === null) return
    throw error
  }
}

// A record as a program would declare it to have it as it is: what dns.findRecords gives as "props", for a
// record that is taken over. A record that is proxied has no TTL of its own, and only what is set is named.
function declares(zone, record) {
  const kind = RECORD_KINDS[record.type]
  const props = { zoneId: zone.id, name: record.name, type: record.type }
  if (kind !== undefined && kind.data !== null) props.data = rekey(record.data ?? {}, camel)
  else props.content = record.content
  if (kind !== undefined && kind.priority && record.priority !== undefined) props.priority = record.priority
  if (record.proxied === true) props.proxied = true
  else props.ttl = record.ttl
  if (typeof record.comment === "string" && record.comment !== "") props.comment = record.comment
  if (Array.isArray(record.tags) && record.tags.length > 0) props.tags = record.tags
  if (plain(record.settings) && Object.keys(record.settings).length > 0) props.settings = rekey(record.settings, camel)
  return props
}

// dns.findRecords: the records of a zone, by name and type when given. Each comes with the ID to adopt it by and
// the props that declare it as it is, so that a zone made by hand is taken over by a loop over this read.
export async function findRecords(api, args) {
  const zone = await zoneOf(api, args.zoneId)
  const query = { type: args.type }
  if (args.name !== undefined) query["name.exact"] = fqdn(args.name, zone.name)
  const found = await api.list("/zones/" + zone.id + "/dns_records", query)
  return found.map((record) => {
    const props = declares(zone, record)
    return {
      id: record.id,
      name: record.name,
      type: record.type,
      content: record.content ?? null,
      data: props.data ?? null,
      priority: record.priority ?? null,
      ttl: record.ttl,
      proxied: record.proxied === true,
      comment: record.comment ?? null,
      tags: record.tags ?? [],
      adopt: inZone(zone.id, record.id),
      props,
    }
  })
}

export const record = { apply, read, destroy }
