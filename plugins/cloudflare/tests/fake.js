// A fake of the part of Cloudflare's API that the plugin's cases use, for "thermite plugin test": zones and their
// settings, DNS records, tunnels and their configuration, and rulesets, kept in memory, the little of Workers, R2,
// KV and D1 that the factory's cases make as parents, and every type the factory generated (scripts/factory), from
// its table. The Workers, R2, KV and D1 types are tested in full against a server in crates/thermite/tests/cloudflare.
// It answers as the real API was seen to
// answer where the driver would know the difference: the envelope and its error codes, a zone that is missing as
// 403, a proxied record's TTL as 1, tags that a free zone has no room for, a tunnel that is still reported after
// it was deleted, a configuration that has to end with a rule for everything, a phase without a ruleset as 404.
//
// handle() gets one request, { method, path, query, headers, body }, and what the fake holds, and returns
// { status, body, state }. It is pure: what it remembers is the state it hands back. GET /__state gives what it
// holds.

// The account every token of the fake reaches, and the zones it starts with: the one the cases name, a zone on a
// plan that has room for tags, and one somebody made by hand, with records for a program to take over.
const ACCOUNT = "00000000000000000000000000000001"
const ZONE = "0000000000000000000000000000d0e5"
const PAID = "00000000000000000000000000009a1d"
const LEGACY = "000000000000000000000000001e9ac1"
// How many records the zone made by hand holds: more than one page of a list.
const LEGACY_RECORDS = 130

const PROXIABLE = ["A", "AAAA", "CNAME"]

// What a zone's settings are before anybody changes them.
const SETTINGS = {
  ssl: "full",
  always_use_https: "off",
  min_tls_version: "1.0",
  "0rtt": "off",
  automatic_https_rewrites: "on",
  tls_1_3: "on",
  browser_cache_ttl: 14400,
  security_header: { strict_transport_security: { enabled: false, max_age: 0, include_subdomains: false, preload: false, nosniff: false } },
}
// The values a setting takes, for the ones that take a word.
const WORDS = {
  ssl: ["off", "flexible", "full", "strict"],
  always_use_https: ["on", "off"],
  min_tls_version: ["1.0", "1.1", "1.2", "1.3"],
  "0rtt": ["on", "off"],
  automatic_https_rewrites: ["on", "off"],
  tls_1_3: ["on", "off", "zrt"],
}

const ok = (state, result, info) => ({
  status: 200,
  body: { success: true, errors: [], messages: [], result, ...(info === undefined ? {} : { result_info: info }) },
  state,
})
const refused = (state, status, code, message) => ({ status, body: { success: false, errors: [{ code, message }], messages: [], result: null }, state })
const unrouted = (state) => refused(state, 404, 7003, "Could not route to the path, perhaps your object identifier is invalid")

function without(map, key) {
  const rest = { ...map }
  delete rest[key]
  return rest
}

// A list, a page at a time, as the API pages one.
function paged(state, request, items) {
  const size = Number(request.query.per_page ?? 20)
  const page = Number(request.query.page ?? 1)
  const info = { page, per_page: size, count: 0, total_count: items.length, total_pages: Math.max(1, Math.ceil(items.length / size)) }
  const shown = items.slice((page - 1) * size, page * size)
  return ok(state, shown, { ...info, count: shown.length })
}

const hex = (number, width) => number.toString(16).padStart(width, "0")

function zoneOf(id, name, plan) {
  return {
    id,
    name,
    status: "active",
    type: "full",
    paused: false,
    name_servers: ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"],
    created_on: "2026-12-07T00:00:00Z",
    account: { id: ACCOUNT, name: "thermite-fake" },
    plan: { name: plan },
  }
}

// The records somebody made by hand: of every common type, and more than one page of them.
function legacy() {
  const records = {}
  const add = (number, fields) => {
    const id = "1e9ac1" + hex(number, 26)
    records[id] = { id, zone: LEGACY, proxiable: PROXIABLE.includes(fields.type), proxied: false, ttl: 1, settings: {}, meta: {}, comment: null, tags: [], created_on: "2026-01-01T00:00:00Z", ...fields }
  }
  add(1, { name: "legacy.example", type: "A", content: "192.0.2.1", proxied: true })
  add(2, { name: "www.legacy.example", type: "CNAME", content: "legacy.example", proxied: true, comment: "the site" })
  add(3, { name: "legacy.example", type: "MX", content: "mx1.mail.example", priority: 10, ttl: 3600 })
  add(4, { name: "legacy.example", type: "MX", content: "mx2.mail.example", priority: 20, ttl: 3600 })
  add(5, { name: "legacy.example", type: "TXT", content: "\"v=spf1 include:_spf.mail.example ~all\"", ttl: 300 })
  add(6, { name: "_dmarc.legacy.example", type: "TXT", content: "\"v=DMARC1; p=none\"" })
  add(7, { name: "_sip._tcp.legacy.example", type: "SRV", content: "10 5 5060 sip.legacy.example", data: { priority: 10, weight: 5, port: 5060, target: "sip.legacy.example" }, priority: 10 })
  add(8, { name: "legacy.example", type: "CAA", content: "0 issue \"letsencrypt.org\"", data: { flags: 0, tag: "issue", value: "letsencrypt.org" } })
  add(9, { name: "sub.legacy.example", type: "NS", content: "ns1.elsewhere.example", ttl: 86400 })
  add(10, { name: "v6.legacy.example", type: "AAAA", content: "2001:db8::1", ttl: 120 })
  for (let number = 11; number <= LEGACY_RECORDS; number++) {
    add(number, { name: "host-" + number + ".legacy.example", type: "A", content: "198.51.100." + (number % 250), ttl: number % 2 === 0 ? 300 : 1 })
  }
  return records
}

// What the fake holds before the first request.
function seeded() {
  return {
    next: 1,
    zones: { [ZONE]: zoneOf(ZONE, "dev.example.org", "Free Website"), [PAID]: zoneOf(PAID, "paid.example", "Pro Website"), [LEGACY]: zoneOf(LEGACY, "legacy.example", "Free Website") },
    records: legacy(),
    settings: {},
    tunnels: {},
    configs: {},
    rulesets: {},
    // The dev account's default Gateway location, which Cloudflare won't delete: the fixture the case of
    // cloudflare.gateway.DnsLocation takes over.
    generated: {
      "cloudflare.gateway.DnsLocation": {
        [ACCOUNT + "/2cdf49f94b180cf913e85c1027855ec5"]: { id: "2cdf49f94b180cf913e85c1027855ec5", name: "thermite-test-dns-location", client_default: true, ecs_support: false, created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z" },
      },
    },
  }
}

// ---- zones and their settings ------------------------------------------------------------------------------------

function zones(request, state, parts, body) {
  const zone = parts[1] === undefined ? undefined : state.zones[parts[1]]
  if (parts.length === 1 && request.method === "GET") {
    const found = Object.values(state.zones).filter(
      (candidate) => (request.query.name === undefined || candidate.name === request.query.name) && (request.query["account.id"] === undefined || candidate.account.id === request.query["account.id"]),
    )
    return paged(state, request, found)
  }
  if (parts.length === 1 && request.method === "POST") {
    if (Object.values(state.zones).some((candidate) => candidate.name === body.name)) return refused(state, 400, 1061, body.name + " already exists")
    if (String(body.name).endsWith(".invalid")) return refused(state, 400, 1099, "We were unable to identify " + body.name + " as a registered domain.")
    const id = hex(state.next, 32)
    const made = { ...zoneOf(id, body.name, "Free Website"), status: "pending", type: body.type ?? "full" }
    return ok({ ...state, next: state.next + 1, zones: { ...state.zones, [id]: made } }, made)
  }
  // A zone that isn't there is answered as one the token doesn't reach.
  if (zone === undefined) return refused(state, 403, 9109, "Invalid zone identifier")
  if (parts.length === 2) {
    if (request.method === "GET") return ok(state, zone)
    if (request.method === "PATCH") {
      const made = { ...zone, ...(body.paused === undefined ? {} : { paused: body.paused }) }
      return ok({ ...state, zones: { ...state.zones, [zone.id]: made } }, made)
    }
    if (request.method === "DELETE") {
      // What is in a zone goes with it.
      const records = Object.fromEntries(Object.entries(state.records).filter(([, record]) => record.zone !== zone.id))
      const under = (map) => Object.fromEntries(Object.entries(map).filter(([key]) => !key.startsWith(zone.id + "/")))
      return ok({ ...state, zones: without(state.zones, zone.id), records, settings: under(state.settings), rulesets: under(state.rulesets) }, { id: zone.id })
    }
  }
  if (parts[2] === "settings" && parts.length === 4) return settings(request, state, zone, parts[3], body)
  if (parts[2] === "dns_records") return records(request, state, zone, parts.slice(3), body)
  if (parts[2] === "rulesets") return rulesets(request, state, zone, parts.slice(3), body)
  if (parts[2] === "workers" && parts[3] === "routes") return routes(request, state, zone, parts.slice(4), body)
  return unrouted(state)
}

function settings(request, state, zone, name, body) {
  if (SETTINGS[name] === undefined) return refused(state, 400, 1003, "Undefined zone setting: " + name)
  const key = zone.id + "/" + name
  const shown = (value) => ({ id: name, value, modified_on: null, editable: true })
  if (request.method === "GET") return ok(state, shown(state.settings[key] ?? SETTINGS[name]))
  if (request.method === "PATCH") {
    const allowed = WORDS[name]
    if (body.value === undefined || (allowed !== undefined && !allowed.includes(body.value))) return refused(state, 400, 1007, "Invalid value for zone setting " + name)
    // A structure is changed in the fields that are given.
    const before = state.settings[key] ?? SETTINGS[name]
    const merged = (a, b) => (a !== null && typeof a === "object" && !Array.isArray(a) && b !== null && typeof b === "object" && !Array.isArray(b) ? Object.fromEntries(Object.keys({ ...a, ...b }).map((field) => [field, b[field] === undefined ? a[field] : merged(a[field], b[field])])) : b)
    const value = merged(before, body.value)
    return ok({ ...state, settings: { ...state.settings, [key]: value } }, shown(value))
  }
  return unrouted(state)
}

// ---- DNS records ---------------------------------------------------------------------------------------------------

// A record's name as the API keeps it: complete and in lower case.
function fqdn(name, zone) {
  const lower = String(name).toLowerCase().replace(/\.$/, "")
  if (lower === "@" || lower === zone.name) return zone.name
  return lower.endsWith("." + zone.name) ? lower : lower + "." + zone.name
}

// What the API makes of a record it is given.
function recordOf(zone, id, body, before) {
  const type = body.type ?? before.type
  const proxied = (body.proxied ?? before.proxied) === true
  const data = body.data ?? before.data
  let content = body.content ?? before.content
  if (data !== undefined && type === "SRV") content = [data.priority, data.weight, data.port, data.target].join(" ")
  if (data !== undefined && type === "CAA") content = data.flags + " " + data.tag + " \"" + data.value + "\""
  // A host name is kept in lower case and without the dot at its end, and a TXT record's text in quotes.
  if (["CNAME", "MX", "NS"].includes(type) && typeof content === "string") content = content.toLowerCase().replace(/\.$/, "")
  if (type === "TXT" && typeof content === "string" && !content.startsWith("\"")) content = "\"" + content + "\""
  const made = {
    ...before,
    id,
    zone: zone.id,
    name: fqdn(body.name ?? before.name, zone),
    type,
    content,
    proxiable: PROXIABLE.includes(type),
    proxied,
    // A proxied record's TTL is always automatic.
    ttl: proxied ? 1 : body.ttl ?? before.ttl ?? 1,
    settings: body.settings ?? before.settings ?? {},
    meta: {},
    comment: body.comment === undefined ? before.comment ?? null : body.comment,
    tags: body.tags ?? before.tags ?? [],
    created_on: before.created_on ?? "2026-12-07T00:00:00Z",
  }
  if (data !== undefined) made.data = data
  if (type === "MX") made.priority = body.priority ?? before.priority
  if (type === "SRV" && data !== undefined) made.priority = data.priority
  return made
}

// Why the API would not take a record, or null.
function refusal(state, zone, record, self) {
  if (record.proxied && !record.proxiable) return [9004, "This record type cannot be proxied."]
  if (!record.proxied && record.ttl !== 1 && (record.ttl < 60 || record.ttl > 86400)) return [9021, "Invalid TTL. Must be between 60 and 86400 seconds, or 1 for Automatic."]
  // A zone on the free plan has no room for tags.
  const quota = zone.plan.name === "Free Website" ? 0 : 20
  if (record.tags.length > quota) return [9300, "DNS record has " + record.tags.length + " tags, exceeding the quota of " + quota + "."]
  const others = Object.values(state.records).filter((other) => other.zone === zone.id && other.id !== self && other.name === record.name)
  if (others.some((other) => other.type === record.type && other.content === record.content)) return [81058, "An identical record already exists."]
  if (others.some((other) => (other.type === "CNAME") !== (record.type === "CNAME") && ["A", "AAAA", "CNAME"].includes(other.type) && ["A", "AAAA", "CNAME"].includes(record.type))) {
    return [81053, "An A, AAAA, or CNAME record with that host already exists."]
  }
  return null
}

// A record as the API reports it: without where the fake keeps it.
const reported = (record) => without(record, "zone")

function records(request, state, zone, rest, body) {
  const mine = Object.values(state.records).filter((record) => record.zone === zone.id)
  if (rest.length === 0 && request.method === "GET") {
    const found = mine.filter((record) => (request.query["name.exact"] === undefined || record.name === request.query["name.exact"]) && (request.query.type === undefined || record.type === request.query.type))
    return paged(state, request, found.map(reported))
  }
  if (rest.length === 0 && request.method === "POST") {
    const id = hex(state.next, 32)
    const made = recordOf(zone, id, body, {})
    const wrong = refusal(state, zone, made, id)
    if (wrong !== null) return refused(state, 400, wrong[0], wrong[1])
    return ok({ ...state, next: state.next + 1, records: { ...state.records, [id]: made } }, reported(made))
  }
  const found = state.records[rest[0]]
  if (found === undefined || found.zone !== zone.id) return refused(state, 404, 81044, "Record does not exist.")
  if (request.method === "GET") return ok(state, reported(found))
  if (request.method === "PATCH") {
    const made = recordOf(zone, found.id, body, found)
    const wrong = refusal(state, zone, made, found.id)
    if (wrong !== null) return refused(state, 400, wrong[0], wrong[1])
    return ok({ ...state, records: { ...state.records, [found.id]: made } }, reported(made))
  }
  if (request.method === "DELETE") return ok({ ...state, records: without(state.records, found.id) }, { id: found.id })
  return unrouted(state)
}

// ---- rulesets ------------------------------------------------------------------------------------------------------

function rulesets(request, state, zone, rest, body) {
  if (rest[0] === "phases" && rest[2] === "entrypoint" && rest.length === 3) {
    const key = zone.id + "/" + rest[1]
    const found = state.rulesets[key]
    if (request.method === "GET") {
      return found === undefined ? refused(state, 404, 10003, "could not find entrypoint ruleset in the " + rest[1] + " phase") : ok(state, found)
    }
    if (request.method === "PUT") {
      const version = String(Number(found === undefined ? 0 : found.version) + 1)
      const rules = (body.rules ?? []).map((rule, at) => {
        if (typeof rule.expression !== "string" || typeof rule.action !== "string") return null
        const id = hex(state.next + at, 32)
        return { enabled: true, ...rule, id, ref: rule.ref ?? id, version: "1", last_updated: "2026-12-07T00:00:00Z" }
      })
      if (rules.includes(null)) return refused(state, 400, 20120, "a rule needs an expression and an action")
      const made = {
        id: found === undefined ? hex(state.next + rules.length, 32) : found.id,
        kind: "zone",
        phase: rest[1],
        name: body.name ?? "default",
        description: body.description ?? "",
        rules,
        version,
        last_updated: "2026-12-07T00:00:00Z",
      }
      return ok({ ...state, next: state.next + rules.length + 1, rulesets: { ...state.rulesets, [key]: made } }, made)
    }
  }
  if (rest.length === 1 && request.method === "DELETE") {
    const key = Object.keys(state.rulesets).find((candidate) => candidate.startsWith(zone.id + "/") && state.rulesets[candidate].id === rest[0])
    if (key === undefined) return refused(state, 404, 10003, "could not find ruleset " + rest[0])
    return { status: 204, body: null, state: { ...state, rulesets: without(state.rulesets, key) } }
  }
  return unrouted(state)
}

// ---- tunnels -------------------------------------------------------------------------------------------------------

// A tunnel as the API reports it. Making one answers with what runs it as well, and so does nothing else.
const tunnelShown = (tunnel) => without(without(tunnel, "token"), "credentials_file")

function tunnels(request, state, rest, body) {
  const all = state.tunnels
  if (rest.length === 0 && request.method === "GET") {
    const found = Object.values(all).filter(
      (tunnel) => (request.query.name === undefined || tunnel.name === request.query.name) && (request.query.is_deleted !== "false" || tunnel.deleted_at === null),
    )
    return paged(state, request, found.map(tunnelShown))
  }
  const taken = (name, self) => Object.values(all).some((tunnel) => tunnel.id !== self && tunnel.deleted_at === null && tunnel.name === name)
  const nameTaken = () => refused(state, 409, 1013, "You already have a tunnel with this name. Delete the existing tunnel, or choose a different name for your new tunnel")
  if (rest.length === 0 && request.method === "POST") {
    if (taken(body.name, undefined)) return nameTaken()
    const id = hex(state.next, 8) + "-0000-4000-8000-" + hex(state.next, 12)
    const remote = body.config_src === "cloudflare"
    const made = {
      id,
      account_tag: ACCOUNT,
      name: body.name,
      created_at: "2026-12-07T00:00:00Z",
      deleted_at: null,
      connections: [],
      status: "inactive",
      tun_type: "cfd_tunnel",
      remote_config: remote,
      config_src: remote ? "cloudflare" : "local",
      token: "fake-tunnel-token-" + id,
      credentials_file: { AccountTag: ACCOUNT, TunnelID: id, TunnelName: body.name, TunnelSecret: "fake-tunnel-secret-" + id },
    }
    return ok({ ...state, next: state.next + 1, tunnels: { ...all, [id]: made } }, made)
  }
  const found = all[rest[0]]
  if (found === undefined) return refused(state, 404, 1002, "Tunnel not found")
  if (rest.length === 1) {
    if (request.method === "GET") return ok(state, tunnelShown(found))
    if (request.method === "PATCH") {
      if (body.name !== undefined && taken(body.name, found.id)) return nameTaken()
      const made = { ...found, name: body.name ?? found.name }
      return ok({ ...state, tunnels: { ...all, [found.id]: made } }, tunnelShown(made))
    }
    if (request.method === "DELETE") {
      // A tunnel that was deleted stays on the books, with the time it was.
      const made = { ...found, deleted_at: found.deleted_at ?? "2026-12-07T00:00:01Z" }
      return ok({ ...state, tunnels: { ...all, [found.id]: made }, configs: without(state.configs, found.id) }, tunnelShown(made))
    }
  }
  if (rest[1] === "token" && request.method === "GET") return ok(state, found.token)
  if (rest[1] === "connections" && request.method === "DELETE") return ok(state, null)
  if (rest[1] === "configurations") {
    const live = state.configs[found.id] ?? { version: 0, config: null }
    const shown = (entry) => ({ tunnel_id: found.id, version: entry.version, config: entry.config, source: found.config_src, created_at: "2026-12-07T00:00:00Z" })
    if (request.method === "GET") return ok(state, shown(live))
    if (request.method === "PUT") {
      const ingress = ((body.config ?? {}).ingress ?? []).map((rule) => rule)
      const last = ingress[ingress.length - 1]
      if (last === undefined || last.hostname !== undefined || last.path !== undefined) {
        return refused(state, 400, 1056, "Bad Configuration: Validation failed: The last ingress rule must match all URLs (i.e. it should not have a hostname or path filter)")
      }
      if (ingress.some((rule) => typeof rule.service !== "string")) return refused(state, 400, 1056, "Bad Configuration: Validation failed: a rule needs a service")
      const made = { version: live.version + 1, config: { ...body.config, ingress, "warp-routing": { enabled: false } } }
      return ok({ ...state, configs: { ...state.configs, [found.id]: made } }, shown(made))
    }
    if (request.method === "DELETE") {
      const made = { version: live.version + 1, config: { "warp-routing": { enabled: false } } }
      return ok({ ...state, configs: { ...state.configs, [found.id]: made } }, shown(made))
    }
  }
  return unrouted(state)
}

// ---- Workers scripts, R2 buckets, KV namespaces and D1 databases --------------------------------------------------
// What the factory's cases make as parents of what they test: a Worker for its schedules or its secrets, a bucket
// for its CORS rules. Kept as small as the plugin's types written by hand need: a script's upload, its settings and
// the ETag of its download, and the create, read and delete of the rest.

// A short digest of a text, for an ETag: the fake has no crypto.
function digest(text) {
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193) >>> 0
  return hex(hash, 8).repeat(4)
}

// The parts of a multipart body, by name.
function formParts(request) {
  const type = String(request.headers["content-type"] ?? "")
  const boundary = /boundary=("?)([^";]+)\1/.exec(type)?.[2]
  const text = typeof request.body === "string" ? request.body : ""
  const parts = {}
  if (boundary === undefined) return parts
  for (const chunk of text.split("--" + boundary)) {
    const split = chunk.indexOf("\r\n\r\n")
    if (split < 0) continue
    const name = /name="([^"]*)"/.exec(chunk.slice(0, split))?.[1]
    if (name !== undefined) parts[name] = chunk.slice(split + 4).replace(/\r\n$/, "")
  }
  return parts
}

const noWorker = (state) => refused(state, 404, 10007, "This Worker does not exist on your account.")

function workersAssetsUpload(request, state) {
  const auth = String(request.headers.authorization ?? "")
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7) : ""
  const sessions = state.workerAssetSessions ?? {}
  const session = sessions[jwt]
  if (session === undefined) return refused(state, 401, 10000, "Invalid assets upload token")
  const parts = formParts(request)
  const stored = { ...(state.workerAssets ?? {}) }
  for (const [hash, content] of Object.entries(parts)) stored[hash] = content
  const remaining = session.hashes.filter((hash) => stored[hash] === undefined)
  if (remaining.length > 0) {
    return { status: 202, body: { success: true, errors: [], messages: [], result: {} }, state: { ...state, workerAssets: stored } }
  }
  const completion = "complete:" + digest(JSON.stringify(session.manifest))
  return {
    status: 201,
    body: { success: true, errors: [], messages: [], result: { jwt: completion } },
    state: { ...state, workerAssets: stored, workerAssetSessions: without(sessions, jwt) },
  }
}

function workers(request, state, rest, body = {}) {
  const scripts = state.scripts ?? {}
  const name = rest[0]
  const found = scripts[name]
  if (rest.length === 2 && rest[1] === "assets-upload-session" && request.method === "POST") {
    const manifest = body.manifest ?? {}
    const stored = state.workerAssets ?? {}
    const hashes = [...new Set(Object.values(manifest).map((entry) => entry.hash))].sort()
    const missing = hashes.filter((hash) => stored[hash] === undefined)
    if (missing.length === 0) {
      return ok(state, { jwt: "complete:" + digest(JSON.stringify(manifest)), buckets: [] })
    }
    const jwt = "upload:" + digest(name + JSON.stringify(manifest))
    const sessions = { ...(state.workerAssetSessions ?? {}), [jwt]: { hashes: missing, manifest } }
    return ok({ ...state, workerAssetSessions: sessions }, { jwt, buckets: [missing] })
  }
  if (rest.length === 1 && request.method === "PUT") {
    const parts = formParts(request)
    const metadata = JSON.parse(parts.metadata ?? "{}")
    const main = metadata.main_module ?? metadata.body_part
    if (parts[main] === undefined) return refused(state, 400, 10021, "Uncaught Error: No such module: " + main)
    const bindings = metadata.bindings ?? []
    // Cloudflare keeps a secret across uploads: one the upload doesn't name stays.
    for (const kept of found?.bindings ?? []) {
      if (kept.type === "secret_text" && !bindings.some((binding) => binding.name === kept.name)) bindings.push(kept)
    }
    const made = {
      id: name,
      etag: digest(parts[main] + (metadata.assets?.jwt ?? "")),
      main,
      bindings,
      assets: metadata.assets === undefined ? undefined : { config: metadata.assets.config ?? {} },
      compatibility_date: metadata.compatibility_date,
      compatibility_flags: metadata.compatibility_flags ?? [],
      subdomain: found?.subdomain ?? false,
      // The modules, as the download gives them back.
      modules: Object.fromEntries(Object.entries(parts).filter(([part]) => part !== "metadata")),
    }
    return ok({ ...state, scripts: { ...scripts, [name]: made } }, { id: name, etag: made.etag, created_on: "2026-12-10T00:00:00Z" })
  }
  // A script this part doesn't know may be one the new Workers API made, a generated type's: what isn't this part's
  // goes on to the generated types.
  if (found === undefined) return rest.length === 1 || ["settings", "subdomain"].includes(rest[1]) || (rest[1] === "secrets" && request.method === "DELETE") ? noWorker(state) : null
  if (rest.length === 1 && request.method === "GET") {
    // The download is the script's modules, as the parts of a form.
    const boundary = "thermite-fake-script"
    const body =
      Object.entries(found.modules ?? {})
        .map(([module, text]) => "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + module + "\"; filename=\"" + module + "\"\r\nContent-Type: application/javascript+module\r\n\r\n" + text + "\r\n")
        .join("") + "--" + boundary + "--\r\n"
    return { status: 200, headers: { etag: "\"" + found.etag + "\"", "cf-entrypoint": found.main, "content-type": "multipart/form-data; boundary=" + boundary }, body, state }
  }
  if (rest.length === 1 && request.method === "DELETE") return ok({ ...state, scripts: without(scripts, name) }, { id: name })
  if (rest[1] === "settings" && request.method === "GET") {
    // A secret's text is never given back. Federated bindings return computed defaults (and sorted GCP scopes),
    // while oidc_token omits default alg/typ.
    const defaultAudience = (binding) => {
      if (binding.provider === "aws") return "sts.amazonaws.com"
      if (binding.provider === "gcp") return "https://iam.googleapis.com/" + binding.workload_identity_provider
      if (binding.provider === "anthropic") return "https://api.anthropic.com"
      if (binding.provider === "openai") return "https://api.openai.com/v1"
      return undefined
    }
    const bindings = found.bindings.map((binding) => {
      if (binding.type === "secret_text") return { name: binding.name, type: "secret_text" }
      if (binding.type === "federated_credential") {
        const out = { ...binding }
        if (out.audience === undefined) {
          const audience = defaultAudience(out)
          if (audience !== undefined) out.audience = audience
        }
        if (out.provider === "gcp") {
          if (Array.isArray(out.scopes)) out.scopes = [...out.scopes].sort()
          else if (out.target_url === undefined) out.scopes = ["https://www.googleapis.com/auth/cloud-platform"]
        }
        return out
      }
      if (binding.type === "oidc_token") {
        const out = { ...binding }
        if (out.alg === "ES256") delete out.alg
        if (out.typ === "JWT") delete out.typ
        return out
      }
      return binding
    })
    return ok(state, { bindings, ...(found.assets === undefined ? {} : { assets: found.assets }), compatibility_date: found.compatibility_date, compatibility_flags: found.compatibility_flags, logpush: false, tags: [], placement: {} })
  }
  if (rest[1] === "secrets" && rest.length === 3 && request.method === "DELETE") {
    const made = { ...found, bindings: found.bindings.filter((binding) => binding.name !== rest[2]) }
    // A secret that workers.ScriptSecret put, a generated type's, goes with the binding.
    const generated = state.generated ?? {}
    const secrets = Object.fromEntries(Object.entries(generated["cloudflare.workers.ScriptSecret"] ?? {}).filter(([key]) => !key.endsWith("/" + name + "/" + rest[2])))
    return ok({ ...state, scripts: { ...scripts, [name]: made }, generated: { ...generated, "cloudflare.workers.ScriptSecret": secrets } }, null)
  }
  if (rest[1] === "subdomain") {
    if (request.method === "GET") return ok(state, { enabled: found.subdomain, previews_enabled: false })
    if (request.method === "POST") {
      const made = { ...found, subdomain: request.body?.enabled === true }
      return ok({ ...state, scripts: { ...scripts, [name]: made } }, { enabled: made.subdomain, previews_enabled: false })
    }
  }
  return null
}

// The hostnames of Workers' own, which the plugin's workers.Domain puts, reads and deletes. Putting a hostname that
// another Worker has moves it, and it keeps its ID.
// A zone's Worker routes. A route that isn't there is answered as Cloudflare does, as a Worker that isn't (10007).
function routes(request, state, zone, rest, body) {
  const all = state.routes ?? {}
  const shown = ({ zone_id: _, ...route }) => route
  if (rest.length === 0 && request.method === "GET") return ok(state, Object.values(all).filter((route) => route.zone_id === zone.id).map(shown))
  if (rest.length === 0 && request.method === "POST") {
    if (Object.values(all).some((route) => route.zone_id === zone.id && route.pattern === body.pattern)) return refused(state, 409, 10020, "A route with the same pattern already exists")
    const id = hex(state.next, 32)
    const made = { id, zone_id: zone.id, pattern: body.pattern, ...(body.script === undefined ? {} : { script: body.script }) }
    return ok({ ...state, next: state.next + 1, routes: { ...all, [id]: made } }, { id })
  }
  if (rest.length !== 1) return unrouted(state)
  const found = all[rest[0]]
  if (found === undefined || found.zone_id !== zone.id) return refused(state, 404, 10007, "This Worker does not exist on your account.")
  if (request.method === "GET") return ok(state, shown(found))
  if (request.method === "PUT") {
    const clash = Object.values(all).some((route) => route.zone_id === zone.id && route.id !== found.id && route.pattern === body.pattern)
    if (clash) return refused(state, 409, 10020, "A route with the same pattern already exists")
    const { script: _, ...kept } = found
    const made = { ...kept, pattern: body.pattern, ...(body.script === undefined ? {} : { script: body.script }) }
    return ok({ ...state, routes: { ...all, [found.id]: made } }, shown(made))
  }
  if (request.method === "DELETE") return ok({ ...state, routes: without(all, found.id) }, { id: found.id })
  return unrouted(state)
}

function domains(request, state, rest, body) {
  const all = state.domains ?? {}
  if (rest.length === 0 && request.method === "GET") {
    return ok(state, Object.values(all).filter((domain) => request.query.hostname === undefined || domain.hostname === request.query.hostname))
  }
  if (rest.length === 0 && request.method === "PUT") {
    const zone = state.zones[body.zone_id]
    if (zone === undefined) return refused(state, 403, 9109, "Invalid zone identifier")
    if ((state.scripts ?? {})[body.service] === undefined) return noWorker(state)
    const there = Object.values(all).find((domain) => domain.hostname === body.hostname)
    const id = there?.id ?? hex(state.next, 32)
    const made = { id, hostname: body.hostname, service: body.service, environment: body.environment ?? "production", zone_id: zone.id, zone_name: zone.name }
    return ok({ ...state, next: state.next + 1, domains: { ...all, [id]: made } }, made)
  }
  const found = all[rest[0]]
  if (rest.length !== 1) return unrouted(state)
  if (found === undefined) return refused(state, 404, 100114, "Domain not found")
  if (request.method === "GET") return ok(state, found)
  if (request.method === "DELETE") return ok({ ...state, domains: without(all, found.id) }, null)
  return unrouted(state)
}

function storage(request, state, rest, body) {
  const at = rest.join("/")
  const buckets = state.buckets ?? {}
  if (at === "r2/buckets" && request.method === "POST") {
    if (buckets[body.name] !== undefined) return refused(state, 409, 10004, "The bucket you tried to create already exists, and you own it.")
    const made = { name: body.name, location: String(body.locationHint ?? "enam").toUpperCase(), creation_date: "2026-12-10T00:00:00Z", storage_class: body.storageClass ?? "Standard" }
    return ok({ ...state, buckets: { ...buckets, [body.name]: made } }, made)
  }
  if (rest[0] === "r2" && rest[1] === "buckets" && rest.length === 3) {
    const found = buckets[rest[2]]
    if (found === undefined) return refused(state, 404, 10006, "The specified bucket does not exist.")
    if (request.method === "GET") return ok(state, found)
    if (request.method === "DELETE") return ok({ ...state, buckets: without(buckets, rest[2]) }, null)
    if (request.method === "PATCH") {
      const made = { ...found, storage_class: request.headers["cf-r2-storage-class"] ?? found.storage_class }
      return ok({ ...state, buckets: { ...buckets, [rest[2]]: made } }, made)
    }
  }
  const namespaces = state.namespaces ?? {}
  if (at === "storage/kv/namespaces") {
    if (request.method === "GET") return paged(state, request, Object.values(namespaces))
    if (request.method === "POST") {
      if (Object.values(namespaces).some((namespace) => namespace.title === body.title)) return refused(state, 400, 10014, "a namespace with this account ID and title already exists")
      const id = hex(state.next, 32)
      const made = { id, title: body.title, supports_url_encoding: true }
      return ok({ ...state, next: state.next + 1, namespaces: { ...namespaces, [id]: made } }, made)
    }
  }
  if (rest[0] === "storage" && rest[2] === "namespaces" && rest.length === 4) {
    const found = namespaces[rest[3]]
    if (found === undefined) return refused(state, 404, 10013, "get namespace: 'namespace not found'")
    if (request.method === "GET") return ok(state, found)
    if (request.method === "PUT") {
      const made = { ...found, title: body.title }
      return ok({ ...state, namespaces: { ...namespaces, [found.id]: made } }, made)
    }
    if (request.method === "DELETE") return ok({ ...state, namespaces: without(namespaces, found.id) }, null)
  }
  const databases = state.databases ?? {}
  if (at === "d1/database") {
    if (request.method === "GET") return paged(state, request, Object.values(databases).filter((database) => request.query.name === undefined || database.name === request.query.name))
    if (request.method === "POST") {
      const uuid = hex(state.next, 8) + "-0000-4000-8000-" + hex(state.next, 12)
      const made = { uuid, name: body.name, created_at: "2026-12-10T00:00:00Z", version: "production", running_in_region: "ENAM", read_replication: { mode: "disabled" } }
      return ok({ ...state, next: state.next + 1, databases: { ...databases, [uuid]: made } }, made)
    }
  }
  if (rest[0] === "d1" && rest[1] === "database" && rest.length === 3) {
    const found = databases[rest[2]]
    if (found === undefined) return refused(state, 404, 7404, "The database could not be found")
    if (request.method === "GET") return ok(state, found)
    if (request.method === "PATCH") {
      const made = { ...found, read_replication: body.read_replication ?? found.read_replication }
      return ok({ ...state, databases: { ...databases, [found.uuid]: made } }, made)
    }
    if (request.method === "DELETE") return ok({ ...state, databases: without(databases, found.uuid) }, null)
  }
  return null
}

// ---- the types the factory generated -------------------------------------------------------------------------------
// One handler for all of them, from the factory's table below: where each type is made, read, changed and deleted,
// which field holds its ID, what names it, what the API never reports back. A patch of the generated layer that
// changes how the API answers changes this table with it, so the plugin and its fake agree.

// factory:begin
// Written by scripts/factory from the generated layer, one type a line. Not edited by hand.
const GENERATED_TYPES = [
  "\"cloudflare.access.Application\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/apps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/apps/{app_id}\",\"update\":\"PUT ~\"},\"own\":\"app_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.ApplicationPolicy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/apps/{app_id}/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/apps/{app_id}/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.CustomPage\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/custom_pages\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/custom_pages/{custom_page_id}\",\"update\":\"PUT ~\"},\"own\":\"custom_page_id\",\"idField\":\"custom_page_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.Group\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/groups/{group_id}\",\"update\":\"PUT ~\"},\"own\":\"group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.IdentityProvider\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/identity_providers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/identity_providers/{identity_provider_id}\",\"update\":\"PUT ~\"},\"own\":\"identity_provider_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.access.IdpFederationGrant\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/idp_federation_grants\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/idp_federation_grants/{grant_id}\"},\"own\":\"grant_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.access.InfrastructureTarget\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/infrastructure/targets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/infrastructure/targets/{target_id}\",\"update\":\"PUT ~\"},\"own\":\"target_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"hostname\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.access.KeyConfiguration\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/access/keys\",\"read\":\"GET /accounts/{account_id}/access/keys\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.access.McpPortal\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/ai-controls/mcp/portals\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/ai-controls/mcp/portals/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.access.McpServer\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/ai-controls/mcp/servers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/ai-controls/mcp/servers/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":true,\"identity\":null,\"writeOnly\":[\"auth_credentials\",\"client_secret\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.access.MtlsCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/certificates/{certificate_id}\",\"update\":\"PUT ~\"},\"own\":\"certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"certificate\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.MtlsHostnameSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/access/certificates/settings\",\"read\":\"GET /accounts/{account_id}/access/certificates/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.access.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.ServiceToken\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/service_tokens\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/service_tokens/{service_token_id}\",\"update\":\"PUT ~\"},\"own\":\"service_token_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"client_secret_version\",\"previous_client_secret_expires_at\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.ShortLivedCertificate\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/apps/{app_id}/ca\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/access/apps/{app_id}/ca\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.access.Tag\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/tags\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/tags/{tag_name}\",\"update\":\"PUT ~\"},\"own\":\"tag_name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.User\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/users\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/users/{user_id}\",\"update\":\"PUT ~\"},\"own\":\"user_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.UserPopulation\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/user_populations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/user_populations/{user_population_id}\",\"update\":\"PUT ~\"},\"own\":\"user_population_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.UserPopulationUser\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/access/user_populations/{user_population_id}/users\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/access/user_populations/{user_population_id}/users/{user_id}\",\"update\":\"PUT ~\"},\"own\":\"user_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.access.ZoneApplication\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/access/apps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/access/apps/{app_id}\",\"update\":\"PUT ~\"},\"own\":\"app_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.ZoneApplicationPolicy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/access/apps/{app_id}/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/access/apps/{app_id}/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.ZoneMtlsCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/access/certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/access/certificates/{certificate_id}\",\"update\":\"PUT ~\"},\"own\":\"certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"certificate\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.access.ZoneShortLivedCertificate\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /zones/{zone_id}/access/apps/{app_id}/ca\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/access/apps/{app_id}/ca\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.accounts.DnsSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /accounts/{account_id}/dns_settings\",\"read\":\"GET /accounts/{account_id}/dns_settings\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.accounts.DnsSettingsInternalView\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dns_settings/views\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dns_settings/views/{view_id}\",\"update\":\"PATCH ~\"},\"own\":\"view_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.accounts.Member\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/members\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/members/{member_id}\",\"update\":\"PUT ~\"},\"own\":\"member_id\",\"idField\":\"id\",\"named\":false,\"identity\":[{\"item\":\"user.email\",\"body\":\"email\"}],\"writeOnly\":[\"email\"],\"secrets\":[],\"fills\":{\"user\":{\"email\":\"{email}\"}}}",
  "\"cloudflare.accounts.OauthClient\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/oauth_clients\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/oauth_clients/{oauth_client_id}\",\"update\":\"PATCH ~\"},\"own\":\"oauth_client_id\",\"idField\":\"oauth_client_id\",\"named\":false,\"identity\":[\"client_name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.accounts.SsoConnector\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/sso_connectors\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/sso_connectors/{sso_connector_id}\",\"update\":\"PATCH ~\"},\"own\":\"sso_connector_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"begin_verification\"],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.accounts.Token\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/tokens\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/tokens/{token_id}\",\"update\":\"PUT ~\"},\"own\":\"token_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.addressing.AddressMap\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/addressing/address_maps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/addressing/address_maps/{address_map_id}\",\"update\":\"PATCH ~\"},\"own\":\"address_map_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.addressing.BgpPrefix\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/addressing/prefixes/{prefix_id}/bgp/prefixes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/addressing/prefixes/{prefix_id}/bgp/prefixes/{bgp_prefix_id}\",\"update\":\"PATCH ~\"},\"own\":\"bgp_prefix_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.addressing.DlsPrefixBinding\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dls/regional_services/prefix_bindings\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dls/regional_services/prefix_bindings/{binding_id}\",\"update\":\"PATCH ~\"},\"own\":\"binding_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.addressing.Prefix\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/addressing/prefixes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/addressing/prefixes/{prefix_id}\",\"update\":\"PATCH ~\"},\"own\":\"prefix_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.addressing.PrefixBinding\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/addressing/prefixes/{prefix_id}/bindings\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/addressing/prefixes/{prefix_id}/bindings/{binding_id}\"},\"own\":\"binding_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.agents.MemoryNamespace\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/agent-memory/namespaces\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/agent-memory/namespaces/{namespace_name}\"},\"own\":\"namespace_name\",\"idField\":\"id\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.aiGateway.CustomDomain\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/custom-domains\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/custom-domains/{hostname}\"},\"own\":\"hostname\",\"idField\":\"hostname\",\"named\":false,\"identity\":[{\"item\":\"hostname\",\"body\":\"domain\"}],\"writeOnly\":[\"domain\",\"minTLS\",\"zone_id\"],\"secrets\":[],\"numbered\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.CustomProvider\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/custom-providers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/custom-providers/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"numbered\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.CustomProviderCost\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/custom-providers/costs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/custom-providers/costs/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"cost_in\",\"cost_out\",\"token_pricing\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.Dataset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/datasets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/datasets/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.Gateway\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.GatewayDynamicRouting\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/routes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/routes/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"elements\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.ModelAlias\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/model_aliases\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/model_aliases/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"numbered\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.aiGateway.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/policies/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiGateway.ProviderConfig\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/provider_configs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-gateway/gateways/{gateway_id}/provider_configs/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"secret\"],\"secrets\":[]}",
  "\"cloudflare.aiSearch.Instance\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-search/instances\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-search/instances/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"chunk\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiSearch.Item\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-search/namespaces/{namespace}/instances/{id}/items\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-search/namespaces/{namespace}/instances/{id}/items/{item_id}\",\"update\":\"PATCH ~\"},\"own\":\"item_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"file\",\"wait_for_completion\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiSearch.Namespace\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-search/namespaces\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-search/namespaces/{name}\",\"update\":\"PUT ~\"},\"own\":\"name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiSearch.NamespaceInstance\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-search/namespaces/{namespace}/instances\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-search/namespaces/{namespace}/instances/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"chunk\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiSearch.Token\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/ai-search/tokens\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/ai-search/tokens/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"cf_api_key\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.aiSecurity.CustomTopics\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/ai-security/custom-topics\",\"read\":\"GET /zones/{zone_id}/ai-security/custom-topics\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.aiSecurity.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/ai-security/settings\",\"read\":\"GET /zones/{zone_id}/ai-security/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.apiShield.Configuration\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/api_gateway/configuration\",\"read\":\"GET /zones/{zone_id}/api_gateway/configuration\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.apiShield.DiscoveryOperation\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/api_gateway/discovery/operations/{discovery_id}\",\"list\":\"GET /zones/{zone_id}/api_gateway/discovery/operations\",\"read\":\"GET /zones/{zone_id}/api_gateway/discovery/operations/{discovery_id}\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.apiShield.Operation\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/api_gateway/operations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/api_gateway/operations/{operation_id}\"},\"own\":\"operation_id\",\"idField\":\"operation_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.apiShield.OperationSchemaValidationSettings\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/schema_validation/settings/operations/{operation_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET /zones/{zone_id}/schema_validation/settings/operations\",\"read\":\"GET /zones/{zone_id}/schema_validation/settings/operations/{operation_id}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.apiShield.Schema\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/api_gateway/user_schemas\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/api_gateway/user_schemas/{schema_id}\",\"update\":\"PATCH ~\"},\"own\":\"schema_id\",\"idField\":\"schema_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"file\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.apiShield.SchemaValidationSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/api_gateway/settings/schema_validation\",\"read\":\"GET /zones/{zone_id}/api_gateway/settings/schema_validation\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.apiShield.UserLabel\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/api_gateway/labels/user\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/api_gateway/labels/user/{name}\",\"update\":\"PUT ~\"},\"own\":\"name\",\"idField\":\"name\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.argo.SmartRouting\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/argo/smart_routing\",\"read\":\"GET /zones/{zone_id}/argo/smart_routing\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.argo.TieredCaching\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/argo/tiered_caching\",\"read\":\"GET /zones/{zone_id}/argo/tiered_caching\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.artifacts.Namespace\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/artifacts/namespaces\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/artifacts/namespaces/{namespace}\"},\"own\":\"namespace\",\"idField\":\"namespace\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.artifacts.Repository\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/artifacts/namespaces/{namespace}/repos\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/artifacts/namespaces/{namespace}/repos/{name}\"},\"own\":\"name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.bots.Management\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/bot_management\",\"read\":\"GET /zones/{zone_id}/bot_management\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.brandProtection.Brand\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /accounts/{account_id}/brand-protection/brands\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/brand-protection/brands\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.brandProtection.BrandPattern\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /accounts/{account_id}/brand-protection/brands/patterns\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/brand-protection/brands/patterns\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.brandProtection.LetterTemplate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/brand-protection/letter/templates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/brand-protection/letter/templates/{template_id}\",\"update\":\"PUT ~\"},\"own\":\"template_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.brandProtection.Logo\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/brand-protection/logos\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/brand-protection/logos/{logo_id}\"},\"own\":\"logo_id\",\"idField\":\"logo_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.brandProtection.TakedownNoticeLetter\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/brand-protection/takedown-notices/{notice_id}/letters\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/brand-protection/takedown-notices/{notice_id}/letters/{letter_id}\"},\"own\":\"letter_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"fields\"],\"secrets\":[]}",
  "\"cloudflare.builds.DeployHook\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/builds/workers/{script_name}/deploy_hooks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/builds/workers/{script_name}/deploy_hooks/{deploy_hook_uuid}\",\"update\":\"PUT ~\"},\"own\":\"deploy_hook_uuid\",\"idField\":\"deploy_hook_uuid\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.builds.Trigger\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/builds/workers\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/builds/workers/{script_tag}\",\"update\":\"PATCH ~\"},\"own\":\"script_tag\",\"idField\":\"script_tag\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.cache.OriginCloudRegion\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/origin/cloud_regions/{origin_ip}\",\"delete\":\"DELETE ~\",\"list\":\"GET /zones/{zone_id}/origin/cloud_regions\",\"read\":\"GET /zones/{zone_id}/origin/cloud_regions/{origin_ip}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.cache.RegionalTieredCache\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/cache/regional_tiered_cache\",\"read\":\"GET /zones/{zone_id}/cache/regional_tiered_cache\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.cache.TieredCache\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/cache/tiered_cache_smart_topology_enable\",\"read\":\"GET /zones/{zone_id}/cache/tiered_cache_smart_topology_enable\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.calls.MoqRelay\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/moq/relays\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/moq/relays/{relay_id}\",\"update\":\"PUT ~\"},\"own\":\"relay_id\",\"idField\":\"relay_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.calls.SfuApp\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/calls/apps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/calls/apps/{app_id}\",\"update\":\"PUT ~\"},\"own\":\"app_id\",\"idField\":\"uid\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.calls.TurnApp\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/calls/turn_keys\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/calls/turn_keys/{key_id}\",\"update\":\"PUT ~\"},\"own\":\"key_id\",\"idField\":\"uid\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.casb.FindingType\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/data-security/posture/finding_types\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/data-security/posture/finding_types/{finding_type_id}\",\"update\":\"PUT ~\"},\"own\":\"finding_type_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.casb.Integration\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/one/integrations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/one/integrations/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"credentials\",\"permissions\"],\"secrets\":[]}",
  "\"cloudflare.casb.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/data-security/posture/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/data-security/posture/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.casb.Webhook\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/data-security/posture/webhooks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/data-security/posture/webhooks/{webhook_id}\",\"update\":\"PUT ~\"},\"own\":\"webhook_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"signing_secret\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cloudforceOne.Collection\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/collections\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/collections/{collection_id}\",\"update\":\"PATCH ~\"},\"own\":\"collection_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"description\",\"project_id\",\"tags\",\"rows\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cloudforceOne.CollectionItem\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/collections/{collection_id}/items\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/collections/{collection_id}/items/{item_id}\",\"update\":\"PATCH ~\"},\"own\":\"item_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cloudforceOne.DatasetGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/events/dataset/-/groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/events/dataset/-/groups/{group_id}\",\"update\":\"PUT ~\"},\"own\":\"group_id\",\"idField\":\"group_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.cloudforceOne.PriorityIntelligence\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/priority-intelligence\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/priority-intelligence/{priority_id}\",\"update\":\"PUT ~\"},\"own\":\"priority_id\",\"idField\":\"priority_id\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.cloudforceOne.Request\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/requests\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/requests/{request_id}\",\"update\":\"PUT ~\"},\"own\":\"request_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"completed_after\",\"completed_before\",\"created_after\",\"created_before\",\"page\",\"per_page\",\"request_type\",\"sort_by\",\"sort_order\"],\"secrets\":[]}",
  "\"cloudflare.cloudforceOne.RequestAsset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/requests/{request_id}/asset\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/requests/{request_id}/asset/{asset_id}\",\"update\":\"PUT ~\"},\"own\":\"asset_id\",\"idField\":\"asset_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.cloudforceOne.RequestPriority\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/requests/priority\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/requests/priority/{priority_id}\",\"update\":\"PUT ~\"},\"own\":\"priority_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"page\",\"per_page\"],\"secrets\":[]}",
  "\"cloudflare.cloudforceOne.RuleById\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/rules/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"actions\",\"commit_message\"],\"secrets\":[],\"numbered\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cloudforceOne.StructuredRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/rules/structured\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/rules/structured/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"condition\",\"status\",\"strings\"],\"secrets\":[],\"numbered\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cloudforceOne.TakedownNotice\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/brand-protection/takedown-notices\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/brand-protection/takedown-notices/{notice_id}\",\"update\":\"PUT ~\"},\"own\":\"notice_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.cloudforceOne.ThreatSignalsSkill\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cloudforce-one/v2/threat-signals/skills\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cloudforce-one/v2/threat-signals/skills/{skill_id}\",\"update\":\"PATCH ~\"},\"own\":\"skill_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.connectivity.DirectoryService\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/connectivity/directory/services\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/connectivity/directory/services/{service_id}\",\"update\":\"PUT ~\"},\"own\":\"service_id\",\"idField\":\"service_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.containers.Application\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/containers/applications\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/containers/applications/{application_id}\",\"update\":\"PATCH ~\"},\"own\":\"application_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.contentScanning.Expression\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/workers/services/{service_name}/environments/{environment_name}/content\",\"read\":\"GET /accounts/{account_id}/workers/services/{service_name}/environments/{environment_name}/content\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.contentScanning.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/content-upload-scan/settings\",\"read\":\"GET /zones/{zone_id}/content-upload-scan/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.customHostnames.CustomHostname\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/custom_hostnames\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/custom_hostnames/{custom_hostname_id}\",\"update\":\"PATCH ~\"},\"own\":\"custom_hostname_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"hostname\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.customHostnames.FallbackOrigin\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/custom_hostnames/fallback_origin\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/custom_hostnames/fallback_origin\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.customHostnames.OriginTrustStore\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/acm/custom_trust_store\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/acm/custom_trust_store/{custom_origin_trust_store_id}\"},\"own\":\"custom_origin_trust_store_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"updated_at\"]}",
  "\"cloudflare.customPages.Asset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/custom_pages/assets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/custom_pages/assets/{asset_name}\",\"update\":\"PUT ~\"},\"own\":\"asset_name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.customPages.Page\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/custom_pages/{identifier}\",\"list\":\"GET /accounts/{account_id}/custom_pages\",\"read\":\"GET /accounts/{account_id}/custom_pages/{identifier}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.customPages.ZoneAsset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/custom_pages/assets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/custom_pages/assets/{asset_name}\",\"update\":\"PUT ~\"},\"own\":\"asset_name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.cws.BasicAuthCredential\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/basic-auth-credentials\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/basic-auth-credentials/{credential_id}\"},\"own\":\"credential_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.BasicAuthSecret\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/basic-auth-credentials/{credential_id}/secrets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/basic-auth-credentials/{credential_id}/secrets/{secret_id}\"},\"own\":\"secret_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"password\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.cws.Deployment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/deployments\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/deployments/{deployment_id}\",\"update\":\"PUT ~\"},\"own\":\"deployment_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.DomainAcl\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/domain-acls\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/domain-acls/{domain_acl_id}\",\"update\":\"PUT ~\"},\"own\":\"domain_acl_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.PolicySet\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/policy-sets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/policy-sets/{policy_set_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_set_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.RegoMetadata\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/rego-metadata\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/rego-metadata/{rego_metadata_id}\",\"update\":\"PUT ~\"},\"own\":\"rego_metadata_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.RegoModule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/rego-modules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/rego-modules/{rego_module_id}\",\"update\":\"PUT ~\"},\"own\":\"rego_module_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.TenantStructure\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/tenant-structures\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/tenant-structures/{structure_id}\",\"update\":\"PUT ~\"},\"own\":\"structure_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.TenantStructureNode\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/tenant-structures/{structure_id}/nodes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/tenant-structures/{structure_id}/nodes/{node_id}\",\"update\":\"PUT ~\"},\"own\":\"node_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.cws.Workload\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cws/workloads\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cws/workloads/{workload_id}\",\"update\":\"PUT ~\"},\"own\":\"workload_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.ddosProtection.DnsRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_dns_protection/configs/dns_protection/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_dns_protection/configs/dns_protection/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ddosProtection.SynFilter\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_tcp_protection/configs/syn_protection/filters\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_tcp_protection/configs/syn_protection/filters/{filter_id}\",\"update\":\"PATCH ~\"},\"own\":\"filter_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ddosProtection.SynRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_tcp_protection/configs/syn_protection/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_tcp_protection/configs/syn_protection/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ddosProtection.TcpAllowlist\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_tcp_protection/configs/allowlist\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_tcp_protection/configs/allowlist/{prefix_id}\",\"update\":\"PATCH ~\"},\"own\":\"prefix_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ddosProtection.TcpFlowFilter\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_tcp_protection/configs/tcp_flow_protection/filters\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_tcp_protection/configs/tcp_flow_protection/filters/{filter_id}\",\"update\":\"PATCH ~\"},\"own\":\"filter_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ddosProtection.TcpFlowRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_tcp_protection/configs/tcp_flow_protection/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_tcp_protection/configs/tcp_flow_protection/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ddosProtection.TcpPrefix\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/advanced_tcp_protection/configs/prefixes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/advanced_tcp_protection/configs/prefixes/{prefix_id}\",\"update\":\"PATCH ~\"},\"own\":\"prefix_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.devices.CustomProfile\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/devices/policy\",\"delete\":\"DELETE ~\",\"list\":\"GET /accounts/{account_id}/devices/policies\",\"read\":\"GET /accounts/{account_id}/devices/policy/{policy_id}\",\"update\":\"PATCH ~\"},\"own\":\"policy_id\",\"idField\":\"policy_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"always_exclude\",\"always_include\",\"speed_test_settings\"],\"secrets\":[]}",
  "\"cloudflare.devices.CustomProfileLocalDomainFallback\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/devices/policy/{policy_id}/fallback_domains\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/devices/policy/{policy_id}/fallback_domains\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.DefaultProfile\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /accounts/{account_id}/devices/policy\",\"read\":\"GET /accounts/{account_id}/devices/policy\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"always_exclude\",\"always_include\",\"speed_test_settings\"],\"secrets\":[]}",
  "\"cloudflare.devices.DefaultProfileCertificates\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/devices/policy/certificates\",\"read\":\"GET /zones/{zone_id}/devices/policy/certificates\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.DefaultProfileLocalDomainFallback\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/devices/policy/fallback_domains\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/devices/policy/fallback_domains\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.DeploymentGroups\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/devices/deployment-groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/devices/deployment-groups/{group_id}\",\"update\":\"PATCH ~\"},\"own\":\"group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.devices.IpProfile\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/devices/ip-profiles\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/devices/ip-profiles/{profile_id}\",\"update\":\"PATCH ~\"},\"own\":\"profile_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.devices.ManagedNetworks\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/devices/networks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/devices/networks/{network_id}\",\"update\":\"PUT ~\"},\"own\":\"network_id\",\"idField\":\"network_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.PostureIntegration\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/devices/posture/integration\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/devices/posture/integration/{integration_id}\",\"update\":\"PATCH ~\"},\"own\":\"integration_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.PostureRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/devices/posture\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/devices/posture/{rule_id}\",\"update\":\"PUT ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.Settings\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/devices/settings\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/devices/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.devices.Subnet\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/zerotrust/subnets/warp\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/zerotrust/subnets/warp/{subnet_id}\",\"update\":\"PATCH ~\"},\"own\":\"subnet_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.dex.Rule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dex/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dex/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dex.Test\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dex/devices/dex_tests\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dex/devices/dex_tests/{dex_test_id}\",\"update\":\"PUT ~\"},\"own\":\"dex_test_id\",\"idField\":\"test_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"listWrap\":\"dex_tests\"}",
  "\"cloudflare.diagnostics.EndpointHealthcheck\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/diagnostics/endpoint-healthchecks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/diagnostics/endpoint-healthchecks/{id}\",\"update\":\"PUT ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dlp.CustomProfile\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/profiles/custom\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/profiles/custom/{profile_id}\",\"update\":\"PUT ~\"},\"own\":\"profile_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.DataClass\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/data_classes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/data_classes/{data_class_id}\",\"update\":\"PUT ~\"},\"own\":\"data_class_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.DataTag\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/data_tag_categories/{category_id}/data_tags\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/data_tag_categories/{category_id}/data_tags/{tag_id}\",\"update\":\"PUT ~\"},\"own\":\"tag_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.DataTagCategory\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/data_tag_categories\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/data_tag_categories/{category_id}\",\"update\":\"PUT ~\"},\"own\":\"category_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.Dataset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/datasets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/datasets/{dataset_id}\",\"update\":\"PUT ~\"},\"own\":\"dataset_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.DocumentFingerprint\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/document_fingerprints\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/document_fingerprints/{document_fingerprint_id}\",\"update\":\"PUT ~\"},\"own\":\"document_fingerprint_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.EmailRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/email/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/email/rules/{rule_id}\",\"update\":\"PUT ~\"},\"own\":\"rule_id\",\"idField\":\"rule_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.Entry\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/entries\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/entries/{entry_id}\",\"update\":\"PUT ~\"},\"own\":\"entry_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.IntegrationEntry\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/custom_prompt_topics\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/custom_prompt_topics/{entry_id}\",\"update\":\"PUT ~\"},\"own\":\"entry_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.PredefinedProfile\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/dlp/profiles/predefined/{profile_id}/config\",\"read\":\"GET /accounts/{account_id}/dlp/profiles/predefined/{profile_id}/config\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dlp.PredefinedProfileConfig\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/profiles/predefined\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/dlp/profiles/predefined/{profile_id}\",\"update\":\"PUT ~\"},\"own\":\"profile_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.ProximityValidator\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/validators/proximity_words\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/validators/proximity_words/{validator_id}\",\"update\":\"PUT ~\"},\"own\":\"validator_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.SensitivityGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/sensitivity_groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/sensitivity_groups/{sensitivity_group_id}\",\"update\":\"PUT ~\"},\"own\":\"sensitivity_group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.SensitivityLevel\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/sensitivity_groups/{sensitivity_group_id}/levels\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/sensitivity_groups/{sensitivity_group_id}/levels/{sensitivity_level_id}\",\"update\":\"PUT ~\"},\"own\":\"sensitivity_level_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dlp.SensitivityLevelOrder\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/dlp/sensitivity_groups/{sensitivity_group_id}/level_order\",\"read\":\"GET /accounts/{account_id}/dlp/sensitivity_groups/{sensitivity_group_id}/level_order\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dlp.Settings\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/dlp/settings\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/dlp/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dlp.WorkerValidator\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dlp/validators/worker\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dlp/validators/worker/{validator_id}\",\"update\":\"PUT ~\"},\"own\":\"validator_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.dns.Firewall\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dns_firewall\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dns_firewall/{dns_firewall_id}\",\"update\":\"PATCH ~\"},\"own\":\"dns_firewall_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"dns_firewall_ip_count\"],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.dns.NameserverSet\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/dns_settings/nameserver_sets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/dns_settings/nameserver_sets/{nameserver_set_id}\",\"update\":\"PATCH ~\"},\"own\":\"nameserver_set_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.dns.RegionalHostname\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/addressing/regional_hostnames\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/addressing/regional_hostnames/{hostname}\",\"update\":\"PATCH ~\"},\"own\":\"hostname\",\"idField\":\"hostname\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.dns.ZoneTransfersAcl\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/secondary_dns/acls\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/secondary_dns/acls/{acl_id}\",\"update\":\"PUT ~\"},\"own\":\"acl_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dns.ZoneTransfersIncoming\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/secondary_dns/incoming\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/secondary_dns/incoming\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dns.ZoneTransfersOutgoing\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/secondary_dns/outgoing\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/secondary_dns/outgoing\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dns.ZoneTransfersPeer\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/secondary_dns/peers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/secondary_dns/peers/{peer_id}\",\"update\":\"PUT ~\"},\"own\":\"peer_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.dns.ZoneTransfersTsig\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/secondary_dns/tsigs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/secondary_dns/tsigs/{tsig_id}\",\"update\":\"PUT ~\"},\"own\":\"tsig_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[\"secret\"]}",
  "\"cloudflare.emailRouting.Address\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email/routing/addresses\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email/routing/addresses/{destination_address_identifier}\",\"update\":\"PATCH ~\"},\"own\":\"destination_address_identifier\",\"idField\":\"id\",\"named\":false,\"identity\":[\"email\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.emailRouting.CatchAll\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/email/routing/rules/catch_all\",\"read\":\"GET /zones/{zone_id}/email/routing/rules/catch_all\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"owner_worker_tag\"],\"secrets\":[]}",
  "\"cloudflare.emailRouting.Dns\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/email/routing/dns\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/email/routing/dns\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.emailRouting.Rule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/email/routing/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/email/routing/rules/{rule_identifier}\",\"update\":\"PUT ~\"},\"own\":\"rule_identifier\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"owner_worker_tag\"],\"secrets\":[]}",
  "\"cloudflare.emailRouting.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/email/routing\",\"read\":\"GET /zones/{zone_id}/email/routing\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.emailSecurity.AllowPolicy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/allow_policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/allow_policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"pattern\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.BlockSender\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/block_senders\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/block_senders/{pattern_id}\",\"update\":\"PUT ~\"},\"own\":\"pattern_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"pattern\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.ContentPolicy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/content_policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/content_policies/{policy_id}\",\"update\":\"PATCH ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.Domain\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/domains\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/domains/{domain_id}\",\"update\":\"PUT ~\"},\"own\":\"domain_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"domain\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.ImpersonationRegistry\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/impersonation_registry\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/impersonation_registry/{impersonation_registry_id}\",\"update\":\"PATCH ~\"},\"own\":\"impersonation_registry_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.SendingDomainRestriction\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/sending_domain_restrictions\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/sending_domain_restrictions/{sending_domain_restriction_id}\",\"update\":\"PATCH ~\"},\"own\":\"sending_domain_restriction_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"domain\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.TrustedDomains\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/trusted_domains\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/trusted_domains/{trusted_domain_id}\",\"update\":\"PUT ~\"},\"own\":\"trusted_domain_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"pattern\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSecurity.UrlIgnorePattern\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email-security/settings/url_ignore_patterns\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email-security/settings/url_ignore_patterns/{pattern_id}\",\"update\":\"PATCH ~\"},\"own\":\"pattern_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"pattern\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.emailSending.Subdomain\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/email/sending/subdomains\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/email/sending/subdomains/{subdomain_id}\",\"update\":\"PATCH ~\"},\"own\":\"subdomain_id\",\"idField\":\"subdomain_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.emailSending.Suppression\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/email/sending/suppressions\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/email/sending/suppressions/{suppression_id}\",\"update\":\"PATCH ~\"},\"own\":\"suppression_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"email\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.firewall.AccessRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/firewall/access_rules/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/firewall/access_rules/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.firewall.Filter\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/filters\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/filters/{filter_id}\",\"update\":\"PUT ~\"},\"own\":\"filter_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"list\":true}",
  "\"cloudflare.firewall.RateLimit\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/rate_limits\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/rate_limits/{rate_limit_id}\",\"update\":\"PUT ~\"},\"own\":\"rate_limit_id\",\"idField\":\"rate_limit_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.firewall.Rule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/firewall/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/firewall/rules/{rule_id}\",\"update\":\"PUT ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.firewall.UserAccessRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user/firewall/access_rules/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /user/firewall/access_rules/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.firewall.UserAgentBlockingRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/firewall/ua_rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/firewall/ua_rules/{ua_rule_id}\",\"update\":\"PUT ~\"},\"own\":\"ua_rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.firewall.WafPayloadLoggingKey\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /{account_or_zone}/{account_or_zone_id}/firewall/payload_logging/key\",\"delete\":\"DELETE ~\",\"read\":\"GET /{account_or_zone}/{account_or_zone_id}/firewall/payload_logging/key\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.firewall.ZoneLockdown\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/firewall/lockdowns\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/firewall/lockdowns/{lock_downs_id}\",\"update\":\"PUT ~\"},\"own\":\"lock_downs_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"priority\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.flagship.App\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/flagship/apps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/flagship/apps/{app_id}\",\"update\":\"PUT ~\"},\"own\":\"app_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.flagship.Flag\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/flagship/apps/{app_id}/flags\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/flagship/apps/{app_id}/flags/{flag_key}\",\"update\":\"PUT ~\"},\"own\":\"flag_key\",\"idField\":\"key\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"updated_at\"]}",
  "\"cloudflare.gateway.Certificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/gateway/certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/gateway/certificates/{certificate_id}\"},\"own\":\"certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"validity_period_days\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.gateway.DnsLocation\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/gateway/locations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/gateway/locations/{location_id}\",\"update\":\"PUT ~\"},\"own\":\"location_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.gateway.List\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/gateway/lists\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/gateway/lists/{list_id}\",\"update\":\"PUT ~\"},\"own\":\"list_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.gateway.Logging\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/gateway/logging\",\"read\":\"GET /accounts/{account_id}/gateway/logging\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.gateway.Pacfile\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/gateway/pacfiles\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/gateway/pacfiles/{pacfile_id}\",\"update\":\"PUT ~\"},\"own\":\"pacfile_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.gateway.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/gateway/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/gateway/rules/{rule_id}\",\"update\":\"PUT ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.gateway.ProxyEndpoint\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/gateway/proxy_endpoints\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/gateway/proxy_endpoints/{proxy_endpoint_id}\",\"update\":\"PATCH ~\"},\"own\":\"proxy_endpoint_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.gateway.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/gateway/configuration\",\"read\":\"GET /accounts/{account_id}/gateway/configuration\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.healthchecks.Healthcheck\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/healthchecks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/healthchecks/{healthcheck_id}\",\"update\":\"PUT ~\"},\"own\":\"healthcheck_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.hyperdrive.Config\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/hyperdrive/configs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/hyperdrive/configs/{hyperdrive_id}\",\"update\":\"PUT ~\"},\"own\":\"hyperdrive_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.iam.ResourceGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/iam/resource_groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/iam/resource_groups/{resource_group_id}\",\"update\":\"PUT ~\"},\"own\":\"resource_group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.iam.UserGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/iam/user_groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/iam/user_groups/{user_group_id}\",\"update\":\"PUT ~\"},\"own\":\"user_group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.iam.UserGroupMember\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/iam/user_groups/{user_group_id}/members\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/iam/user_groups/{user_group_id}/members/{member_id}\"},\"own\":\"member_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.iam.UserGroupMembers\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/iam/user_groups/{user_group_id}/members\",\"read\":\"GET /accounts/{account_id}/iam/user_groups/{user_group_id}/members\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.images.Image\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/images/v1\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/images/v1/{image_id}\",\"update\":\"PATCH ~\"},\"own\":\"image_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"file\",\"metadata\",\"url\"],\"secrets\":[]}",
  "\"cloudflare.images.SourcingKitSource\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/images/v2/sourcingkit/sources\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/images/v2/sourcingkit/sources/{source_id}\",\"update\":\"PATCH ~\"},\"own\":\"source_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"account\",\"secret\"],\"secrets\":[]}",
  "\"cloudflare.images.Variant\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/images/v1/variants\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/images/v1/variants/{variant_id}\",\"update\":\"PATCH ~\"},\"own\":\"variant_id\",\"idField\":\"variant_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"id\",\"neverRequireSignedURLs\",\"options\"],\"secrets\":[]}",
  "\"cloudflare.intel.Sinkhole\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/intel/sinkholes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/intel/sinkholes/{sinkhole_id}\",\"update\":\"PUT ~\"},\"own\":\"sinkhole_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"r2_secret\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.intel.SinkholeIngress\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/intel/sinkholes/{sinkhole_id}/ingresses\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/intel/sinkholes/{sinkhole_id}/ingresses/{ingress_id}\",\"update\":\"PUT ~\"},\"own\":\"ingress_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.k2.Stream\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/k2/streams\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/k2/streams/{stream_id}\",\"update\":\"PATCH ~\"},\"own\":\"stream_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.kv.Value\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/storage/kv/namespaces/{namespace_id}/values/{key_name}\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/storage/kv/namespaces/{namespace_id}/values/{key_name}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"raw\":\"value\",\"fieldReads\":{\"metadata\":\"GET /accounts/{account_id}/storage/kv/namespaces/{namespace_id}/metadata/{key_name}\"}}",
  "\"cloudflare.leakedCredentials.Check\":{\"kind\":\"setting\",\"ops\":{\"create\":\"POST /zones/{zone_id}/leaked-credential-checks\",\"read\":\"GET /zones/{zone_id}/leaked-credential-checks\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.leakedCredentials.Rule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/leaked-credential-checks/detections\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/leaked-credential-checks/detections/{detection_id}\",\"update\":\"PUT ~\"},\"own\":\"detection_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.lists.Item\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/rules/lists/{list_id}/items\",\"delete\":\"DELETE ^\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/rules/lists/{list_id}/items/{item_id}\"},\"own\":\"item_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"ip\"],\"writeOnly\":[],\"secrets\":[],\"list\":true,\"async\":{\"answers\":\"operation_id\",\"path\":\"GET /accounts/{account_id}/rules/lists/bulk_operations/{operation_id}\",\"field\":\"status\",\"ready\":\"completed\"},\"deleteBody\":{\"items\":[{\"id\":\"{item_id}\"}]}}",
  "\"cloudflare.lists.List\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/rules/lists\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/rules/lists/{list_id}\",\"update\":\"PUT ~\"},\"own\":\"list_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.loadBalancers.AccountLoadBalancer\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/load_balancers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/load_balancers/{load_balancer_id}\",\"update\":\"PUT ~\"},\"own\":\"load_balancer_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.loadBalancers.LoadBalancer\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/load_balancers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/load_balancers/{load_balancer_id}\",\"update\":\"PUT ~\"},\"own\":\"load_balancer_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.loadBalancers.Monitor\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/load_balancers/monitors\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/load_balancers/monitors/{monitor_id}\",\"update\":\"PUT ~\"},\"own\":\"monitor_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.loadBalancers.MonitorGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/load_balancers/monitor_groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/load_balancers/monitor_groups/{monitor_group_id}\",\"update\":\"PUT ~\"},\"own\":\"monitor_group_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.loadBalancers.Pool\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/load_balancers/pools\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/load_balancers/pools/{pool_id}\",\"update\":\"PUT ~\"},\"own\":\"pool_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.loadBalancers.UserMonitor\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user/load_balancers/monitors\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /user/load_balancers/monitors/{monitor_id}\",\"update\":\"PUT ~\"},\"own\":\"monitor_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.loadBalancers.UserPool\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user/load_balancers/pools\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /user/load_balancers/pools/{pool_id}\",\"update\":\"PUT ~\"},\"own\":\"pool_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.logpush.Job\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/logpush/jobs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/logpush/jobs/{job_id}\",\"update\":\"PUT ~\"},\"own\":\"job_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"filter\",\"ownership_challenge\"],\"secrets\":[\"destination_conf\"]}",
  "\"cloudflare.logpush.OwnershipChallenge\":{\"kind\":\"setting\",\"ops\":{\"create\":\"POST /{account_or_zone}/{account_or_zone_id}/monetization\",\"read\":\"GET /{account_or_zone}/{account_or_zone_id}/monetization\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"acceptedTermsOfService\"],\"secrets\":[]}",
  "\"cloudflare.logpush.Transformer\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/logpush/transformers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/logpush/transformers/{transformer_id}\",\"update\":\"PUT ~\"},\"own\":\"transformer_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"code\"],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.logpush.ZoneJob\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/logpush/jobs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/logpush/jobs/{job_id}\",\"update\":\"PUT ~\"},\"own\":\"job_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"filter\",\"ownership_challenge\"],\"secrets\":[]}",
  "\"cloudflare.logs.CmbConfig\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /accounts/{account_id}/logs/control/cmb/config\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/logs/control/cmb/config\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.logs.ExplorerDataset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/logs/explorer/datasets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/logs/explorer/datasets/{dataset_id}\",\"update\":\"PUT ~\"},\"own\":\"dataset_id\",\"idField\":\"dataset_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.logs.FieldExtractor\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/field_extractors/{extractor}\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/field_extractors/{extractor}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.logs.LogpullRetention\":{\"kind\":\"setting\",\"ops\":{\"create\":\"POST /zones/{zone_id}/logs/control/retention/flag\",\"read\":\"GET /zones/{zone_id}/logs/control/retention/flag\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicNetworkMonitoring.Configuration\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/mnm/config\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/mnm/config\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicNetworkMonitoring.Rule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/mnm/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/mnm/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicTransit.Cf1Site\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/cf1_sites\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/cf1_sites/{cf1_site_id}\",\"update\":\"PATCH ~\"},\"own\":\"cf1_site_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.magicTransit.Cf1SiteRamp\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/cf1_sites/{cf1_site_id}/ramps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/cf1_sites/{cf1_site_id}/ramps/{ramp_id}\"},\"own\":\"ramp_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.magicTransit.Connector\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/connectors\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/connectors/{connector_id}\",\"update\":\"PUT ~\"},\"own\":\"connector_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[\"license_key\"]}",
  "\"cloudflare.magicTransit.RedundancyGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/redundancy_groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/redundancy_groups/{redundancy_group_id}\",\"update\":\"PUT ~\"},\"own\":\"redundancy_group_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"members\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.magicTransit.Site\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/sites\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/sites/{site_id}\",\"update\":\"PUT ~\"},\"own\":\"site_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicTransit.SiteAcl\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/sites/{site_id}/acls\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/sites/{site_id}/acls/{acl_id}\",\"update\":\"PUT ~\"},\"own\":\"acl_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicTransit.SiteLan\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/sites/{site_id}/lans\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/sites/{site_id}/lans/{lan_id}\",\"update\":\"PUT ~\"},\"own\":\"lan_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicTransit.SiteWan\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/sites/{site_id}/wans\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/sites/{site_id}/wans/{wan_id}\",\"update\":\"PUT ~\"},\"own\":\"wan_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.magicWan.BgpFilterProfile\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/bgp/filter_profiles\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/bgp/filter_profiles/{profile_id}\",\"update\":\"PUT ~\"},\"own\":\"profile_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.magicWan.GreTunnel\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/gre_tunnels\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/gre_tunnels/{gre_tunnel_id}\",\"update\":\"PUT ~\"},\"own\":\"gre_tunnel_id\",\"idField\":\"gre_tunnel_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"automatic_return_routing\",\"bgp\",\"cloudflare_gre_endpoint\",\"customer_gre_endpoint\",\"description\",\"health_check\",\"interface_address\",\"interface_address6\",\"mtu\",\"name\",\"ttl\"],\"secrets\":[]}",
  "\"cloudflare.magicWan.IpsecTunnel\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/ipsec_tunnels\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/ipsec_tunnels/{ipsec_tunnel_id}\",\"update\":\"PUT ~\"},\"own\":\"ipsec_tunnel_id\",\"idField\":\"ipsec_tunnel_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"automatic_return_routing\",\"bgp\",\"cloudflare_endpoint\",\"custom_remote_identities\",\"customer_endpoint\",\"description\",\"health_check\",\"interface_address\",\"interface_address6\",\"name\",\"psk\",\"replay_protection\"],\"secrets\":[]}",
  "\"cloudflare.magicWan.StaticRoute\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/magic/routes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/magic/routes/{route_id}\",\"update\":\"PUT ~\"},\"own\":\"route_id\",\"idField\":\"route_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"description\",\"nexthop\",\"prefix\",\"priority\",\"scope\",\"weight\"],\"secrets\":[]}",
  "\"cloudflare.networkInterconnects.Cni\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cni/cnis\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cni/cnis/{cni}\",\"update\":\"PUT ~\"},\"own\":\"cni\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.networkInterconnects.Interconnect\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/cni/interconnects\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/cni/interconnects/{icon}\"},\"own\":\"icon\",\"idField\":\"icon\",\"named\":false,\"identity\":null,\"writeOnly\":[\"account\",\"bandwidth\",\"pairing_key\"],\"secrets\":[]}",
  "\"cloudflare.notifications.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/alerting/v3/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/alerting/v3/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.notifications.Silence\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/alerting/v3/silences\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/alerting/v3/silences/{silence_id}\"},\"own\":\"silence_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"policy_id\",\"start_time\",\"end_time\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"list\":true}",
  "\"cloudflare.notifications.Webhooks\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/alerting/v3/destinations/webhooks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/alerting/v3/destinations/webhooks/{webhook_id}\",\"update\":\"PUT ~\"},\"own\":\"webhook_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[\"secret\"],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.observatory.ScheduledTest\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /zones/{zone_id}/speed_api/schedule/{url}\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/speed_api/schedule/{url}\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.organizations.Member\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /organizations/{organization_id}/members\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /organizations/{organization_id}/members/{member_id}\"},\"own\":\"member_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"member\"],\"secrets\":[]}",
  "\"cloudflare.organizations.Organization\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /organizations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /organizations/{organization_id}\",\"update\":\"PUT ~\"},\"own\":\"organization_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.organizations.Profile\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /organizations/{organization_id}/profile\",\"read\":\"GET /organizations/{organization_id}/profile\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.pageRules.PageRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/pagerules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/pagerules/{pagerule_id}\",\"update\":\"PUT ~\"},\"own\":\"pagerule_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.pageShield.Policy\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/page_shield/policies\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/page_shield/policies/{policy_id}\",\"update\":\"PUT ~\"},\"own\":\"policy_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.pages.Deployment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/pages/projects/{project_name}/deployments\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/pages/projects/{project_name}/deployments/{deployment_id}\"},\"own\":\"deployment_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"_headers\",\"_redirects\",\"_routes.json\",\"_worker.bundle\",\"_worker.js\",\"branch\",\"commit_dirty\",\"commit_hash\",\"commit_message\",\"functions-filepath-routing-config.json\",\"manifest\",\"pages_build_output_dir\",\"wrangler_config_hash\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.pages.Domain\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/pages/projects/{project_name}/domains\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/pages/projects/{project_name}/domains/{domain_name}\",\"update\":\"PATCH ~\"},\"own\":\"domain_name\",\"idField\":\"id\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.pages.Project\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/pages/projects\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/pages/projects/{project_name}\",\"update\":\"PATCH ~\"},\"own\":\"project_name\",\"idField\":\"id\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.pipelines.Pipeline\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/pipelines/v1/pipelines\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/pipelines/v1/pipelines/{pipeline_id}\"},\"own\":\"pipeline_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.pipelines.Sink\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/pipelines/v1/sinks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/pipelines/v1/sinks/{sink_id}\",\"update\":\"PATCH ~\"},\"own\":\"sink_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.pipelines.Stream\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/pipelines/v1/streams\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/pipelines/v1/streams/{stream_id}\",\"update\":\"PATCH ~\"},\"own\":\"stream_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.precursor.Precursor\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/precursor\",\"read\":\"GET /zones/{zone_id}/precursor\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.queues.Consumer\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/queues/{queue_id}/consumers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/queues/{queue_id}/consumers/{consumer_id}\",\"update\":\"PUT ~\"},\"own\":\"consumer_id\",\"idField\":\"consumer_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"script_name\"],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.queues.Queue\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/queues\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/queues/{queue_id}\",\"update\":\"PUT ~\"},\"own\":\"queue_id\",\"idField\":\"queue_id\",\"named\":false,\"identity\":[\"queue_name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.r2.BucketCors\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/r2/buckets/{bucket_name}/cors\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/r2/buckets/{bucket_name}/cors\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.r2.BucketEventNotification\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/event_notifications/r2/{bucket_name}/configuration/queues/{queue_id}\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/event_notifications/r2/{bucket_name}/configuration/queues/{queue_id}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.r2.BucketLifecycle\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/r2/buckets/{bucket_name}/lifecycle\",\"read\":\"GET /accounts/{account_id}/r2/buckets/{bucket_name}/lifecycle\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.r2.BucketLock\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/r2/buckets/{bucket_name}/lock\",\"read\":\"GET /accounts/{account_id}/r2/buckets/{bucket_name}/lock\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.r2.BucketSippy\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/r2/buckets/{bucket_name}/sippy\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/r2/buckets/{bucket_name}/sippy\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.r2.CustomDomain\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/r2/buckets/{bucket_name}/domains/custom\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/r2/buckets/{bucket_name}/domains/custom/{domain}\",\"update\":\"PUT ~\"},\"own\":\"domain\",\"idField\":\"domain\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.r2.DataCatalog\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /accounts/{account_id}/r2-catalog/{bucket_name}/enable\",\"delete\":\"POST /accounts/{account_id}/r2-catalog/{bucket_name}/disable\",\"read\":\"GET /accounts/{account_id}/r2-catalog/{bucket_name}\",\"update\":\"POST /accounts/{account_id}/r2-catalog/{bucket_name}/maintenance-configs\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"credential\"],\"secrets\":[]}",
  "\"cloudflare.r2.ManagedDomain\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/r2/buckets/{bucket_name}/domains/managed\",\"read\":\"GET /accounts/{account_id}/r2/buckets/{bucket_name}/domains/managed\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.realtimeKit.MeetingParticipant\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/realtime/kit/{app_id}/meetings/{meeting_id}/participants\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/realtime/kit/{app_id}/meetings/{meeting_id}/participants/{participant_id}\",\"update\":\"PUT ~\"},\"own\":\"participant_id\",\"idField\":\"participant_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"custom_participant_id\",\"name\",\"picture\",\"preset_name\",\"token\"],\"secrets\":[]}",
  "\"cloudflare.realtimeKit.Preset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/realtime/kit/{app_id}/presets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/realtime/kit/{app_id}/presets/{preset_id}\",\"update\":\"PUT ~\"},\"own\":\"preset_id\",\"idField\":\"preset_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"config\",\"name\",\"permissions\",\"ui\"],\"secrets\":[]}",
  "\"cloudflare.realtimeKit.Webhook\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/realtime/kit/{app_id}/webhooks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/realtime/kit/{app_id}/webhooks/{webhook_id}\",\"update\":\"PUT ~\"},\"own\":\"webhook_id\",\"idField\":\"webhook_id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"enabled\",\"events\",\"name\",\"url\"],\"secrets\":[]}",
  "\"cloudflare.rules.CloudConnectorRules\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/cloud_connector/rules\",\"read\":\"GET /zones/{zone_id}/cloud_connector/rules\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"root\":\"rules\",\"answerRoot\":\"rules\"}",
  "\"cloudflare.rules.ManagedTransforms\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/managed_headers\",\"read\":\"GET /zones/{zone_id}/managed_headers\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.rules.MonetizationRules\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/monetization/rules\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/monetization/rules\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.rules.UrlNormalizationSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/url_normalization\",\"read\":\"GET /zones/{zone_id}/url_normalization\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.rulesets.AccountRuleset\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/rulesets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/rulesets/{ruleset_id}\",\"update\":\"PUT ~\"},\"own\":\"ruleset_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.schemaValidation.OperationSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/schema_validation/settings/operations\",\"read\":\"GET /zones/{zone_id}/schema_validation/settings/operations\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.schemaValidation.Schemas\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/schema_validation/schemas\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/schema_validation/schemas/{schema_id}\",\"update\":\"PATCH ~\"},\"own\":\"schema_id\",\"idField\":\"schema_id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.schemaValidation.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/schema_validation/settings\",\"read\":\"GET /zones/{zone_id}/schema_validation/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.scim.Group\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/scim/v2/Groups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/scim/v2/Groups/{group_id}\",\"update\":\"PUT ~\"},\"own\":\"group_id\",\"idField\":\"group_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.scim.User\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/scim/v2/Users\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/scim/v2/Users/{user_id}\",\"update\":\"PUT ~\"},\"own\":\"user_id\",\"idField\":\"user_id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.secretsStore.Secret\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/secrets_store/stores/{store_id}/secrets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/secrets_store/stores/{store_id}/secrets/{secret_id}\",\"update\":\"PATCH ~\"},\"own\":\"secret_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"value\"],\"secrets\":[],\"fills\":{\"status\":\"active\"},\"list\":true,\"first\":true}",
  "\"cloudflare.secretsStore.Store\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/secrets_store/stores\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/secrets_store/stores/{store_id}\"},\"own\":\"store_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.securityCenter.InsightsConfiguration\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/security-center/state\",\"read\":\"GET /accounts/{account_id}/security-center/state\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.sharing.ExcludedRecipient\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/shares/{share_id}/excluded-recipients\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/shares/{share_id}/excluded-recipients/{excluded_recipient_id}\"},\"own\":\"excluded_recipient_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.sharing.Recipient\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/shares/{share_id}/recipients\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/shares/{share_id}/recipients/{recipient_id}\"},\"own\":\"recipient_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"recipient_account_id\"],\"secrets\":[]}",
  "\"cloudflare.sharing.Resource\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/shares/{share_id}/resources\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/shares/{share_id}/resources/{share_resource_id}\",\"update\":\"PUT ~\"},\"own\":\"share_resource_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.sharing.Share\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/shares\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/shares/{share_id}\",\"update\":\"PUT ~\"},\"own\":\"share_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"excluded_recipients\",\"recipients\"],\"secrets\":[]}",
  "\"cloudflare.smartShield.Healthcheck\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/smart_shield/healthchecks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/smart_shield/healthchecks/{healthcheck_id}\",\"update\":\"PUT ~\"},\"own\":\"healthcheck_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.snippets.Rules\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/snippets/snippet_rules\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/snippets/snippet_rules\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.snippets.Snippet\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/snippets/{snippet_name}\",\"delete\":\"DELETE ~\",\"list\":\"GET /zones/{zone_id}/snippets\",\"read\":\"GET /zones/{zone_id}/snippets/{snippet_name}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"metadata\",\"main.js\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.snippets.Snippets\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/snippets/{snippet_name}\",\"delete\":\"DELETE ~\",\"list\":\"GET /zones/{zone_id}/snippets\",\"read\":\"GET /zones/{zone_id}/snippets/{snippet_name}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"metadata\",\"main.js\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.spectrum.Application\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/spectrum/apps\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/spectrum/apps/{app_id}\",\"update\":\"PUT ~\"},\"own\":\"app_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ssl.AuthenticatedOriginPullsCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/origin_tls_client_auth\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/origin_tls_client_auth/{certificate_id}\"},\"own\":\"certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"private_key\"],\"secrets\":[]}",
  "\"cloudflare.ssl.AuthenticatedOriginPullsHostnameCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/origin_tls_client_auth/hostnames/certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/origin_tls_client_auth/hostnames/certificates/{certificate_id}\"},\"own\":\"certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"private_key\"],\"secrets\":[]}",
  "\"cloudflare.ssl.AuthenticatedOriginPullsSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/origin_tls_client_auth/settings\",\"read\":\"GET /zones/{zone_id}/origin_tls_client_auth/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.ssl.CertificateAuthoritiesHostnameAssociations\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/certificate_authorities/hostname_associations\",\"read\":\"GET /zones/{zone_id}/certificate_authorities/hostname_associations\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"mtls_certificate_id\"],\"secrets\":[]}",
  "\"cloudflare.ssl.CertificatePack\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/ssl/certificate_packs/{certificate_pack_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET /zones/{zone_id}/ssl/certificate_packs\",\"read\":\"GET /zones/{zone_id}/ssl/certificate_packs/{certificate_pack_id}\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.ssl.ClientCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/client_certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/client_certificates/{client_certificate_id}\",\"update\":\"PATCH ~\"},\"own\":\"client_certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.ssl.CtAlerting\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/ct/alerting\",\"read\":\"GET /zones/{zone_id}/ct/alerting\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.ssl.CustomCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/custom_certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/custom_certificates/{custom_certificate_id}\",\"update\":\"PATCH ~\"},\"own\":\"custom_certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"certificate\",\"deploy\",\"policy\",\"private_key\",\"type\"],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.ssl.CustomCsr\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/custom_csrs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/custom_csrs/{custom_csr_id}\"},\"own\":\"custom_csr_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.ssl.HostnameTlsSetting\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/hostnames/settings/{setting_id}/{hostname}\",\"delete\":\"DELETE ~\",\"list\":\"GET /zones/{zone_id}/hostnames/settings/{setting_id}\",\"read\":\"GET /zones/{zone_id}/hostnames/settings/{setting_id}/{hostname}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.ssl.KeylessCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/keyless_certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/keyless_certificates/{keyless_certificate_id}\",\"update\":\"PATCH ~\"},\"own\":\"keyless_certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"bundle_method\",\"certificate\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.ssl.MtlsCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/mtls_certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/mtls_certificates/{mtls_certificate_id}\"},\"own\":\"mtls_certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"private_key\"],\"secrets\":[]}",
  "\"cloudflare.ssl.OriginCaCertificate\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /certificates\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /certificates/{certificate_id}\"},\"own\":\"certificate_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"csr\",\"requested_validity\",\"zone_id\"],\"secrets\":[]}",
  "\"cloudflare.ssl.OriginTlsComplianceModes\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/settings/origin_tls_compliance_modes\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/settings/origin_tls_compliance_modes\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.ssl.TotalTls\":{\"kind\":\"setting\",\"ops\":{\"create\":\"POST /zones/{zone_id}/acm/total_tls\",\"read\":\"GET /zones/{zone_id}/acm/total_tls\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.ssl.UniversalSetting\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/ssl/universal/settings\",\"read\":\"GET /zones/{zone_id}/ssl/universal/settings\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.ssl.ZoneCustomCsr\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/custom_csrs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/custom_csrs/{custom_csr_id}\"},\"own\":\"custom_csr_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.stream.AudioTrack\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /{account_or_zone}/{account_or_zone_id}/custom_pages/{identifier}\",\"list\":\"GET /{account_or_zone}/{account_or_zone_id}/custom_pages\",\"read\":\"GET /{account_or_zone}/{account_or_zone_id}/custom_pages/{identifier}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.stream.CaptionLanguage\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/stream/{identifier}/captions/{language}\",\"delete\":\"DELETE ~\",\"list\":\"GET /accounts/{account_id}/stream/{identifier}/captions\",\"read\":\"GET /accounts/{account_id}/stream/{identifier}/captions/{language}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"file\"],\"secrets\":[]}",
  "\"cloudflare.stream.Download\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /accounts/{account_id}/stream/{identifier}/downloads\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/stream/{identifier}/downloads\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.stream.Key\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workflows/concurrency\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workflows/concurrency/{key_id}\",\"update\":\"PATCH ~\"},\"own\":\"key_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.stream.LiveInput\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/stream/live_inputs\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/stream/live_inputs/{live_input_identifier}\",\"update\":\"PUT ~\"},\"own\":\"live_input_identifier\",\"idField\":\"live_input_identifier\",\"named\":false,\"identity\":null,\"writeOnly\":[\"defaultCreator\"],\"secrets\":[]}",
  "\"cloudflare.stream.Video\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/stream\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/stream/{identifier}\"},\"own\":\"identifier\",\"idField\":\"identifier\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.stream.Watermark\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/stream/watermarks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/stream/watermarks/{identifier}\"},\"own\":\"identifier\",\"idField\":\"identifier\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"url\"],\"secrets\":[]}",
  "\"cloudflare.stream.Webhook\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/stream/webhook\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/stream/webhook\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[\"secret\"]}",
  "\"cloudflare.tokenValidation.Config\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/token_validation/config\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/token_validation/config/{config_id}\",\"update\":\"PATCH ~\"},\"own\":\"config_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.tokenValidation.Rules\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/token_validation/rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/token_validation/rules/{rule_id}\",\"update\":\"PATCH ~\"},\"own\":\"rule_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"title\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.tunnels.Route\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/teamnet/routes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/teamnet/routes/{route_id}\",\"update\":\"PATCH ~\"},\"own\":\"route_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.tunnels.VirtualNetwork\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/teamnet/virtual_networks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/teamnet/virtual_networks/{virtual_network_id}\",\"update\":\"PATCH ~\"},\"own\":\"virtual_network_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"is_default\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.tunnels.WarpConnector\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/warp_connector\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/warp_connector/{tunnel_id}\",\"update\":\"PATCH ~\"},\"own\":\"tunnel_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"ha\"],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.tunnels.WarpConnectorConfig\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/warp_connector/{tunnel_id}/configurations\",\"read\":\"GET /accounts/{account_id}/warp_connector/{tunnel_id}/configurations\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.tunnels.WarpConnectorHostname\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/warp_connector/{tunnel_id}/hostnames\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/warp_connector/{tunnel_id}/hostnames/{hostname_id}\",\"update\":\"PATCH ~\"},\"own\":\"hostname_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"hostname\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.tunnels.WarpHostname\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/warp/{tunnel_id}/hostnames\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/warp/{tunnel_id}/hostnames/{hostname_id}\",\"update\":\"PATCH ~\"},\"own\":\"hostname_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"hostname\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.turnstile.Widget\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/challenges/widgets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/challenges/widgets/{sitekey}\",\"update\":\"PUT ~\"},\"own\":\"sitekey\",\"idField\":\"sitekey\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[\"secret\"],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.user.Token\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user/tokens\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /user/tokens/{token_id}\",\"update\":\"PUT ~\"},\"own\":\"token_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.vectorize.Index\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/vectorize/v2/indexes\",\"read\":\"GET /accounts/{account_id}/vectorize/v2/indexes/{index_name}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"index_name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.vulnerabilityScanner.Credential\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/vuln_scanner/credential_sets/{credential_set_id}/credentials\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/vuln_scanner/credential_sets/{credential_set_id}/credentials/{credential_id}\",\"update\":\"PUT ~\"},\"own\":\"credential_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"value\"],\"secrets\":[]}",
  "\"cloudflare.vulnerabilityScanner.CredentialSet\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/vuln_scanner/credential_sets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/vuln_scanner/credential_sets/{credential_set_id}\",\"update\":\"PUT ~\"},\"own\":\"credential_set_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.vulnerabilityScanner.TargetEnvironment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/vuln_scanner/target_environments\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/vuln_scanner/target_environments/{target_environment_id}\",\"update\":\"PUT ~\"},\"own\":\"target_environment_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.waitingRooms.Event\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/waiting_rooms/{waiting_room_id}/events\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/waiting_rooms/{waiting_room_id}/events/{event_id}\",\"update\":\"PUT ~\"},\"own\":\"event_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.waitingRooms.Rules\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/waiting_rooms/{waiting_room_id}/rules\",\"read\":\"GET /zones/{zone_id}/waiting_rooms/{waiting_room_id}/rules\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.waitingRooms.Settings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/waiting_rooms/settings\",\"read\":\"GET /zones/{zone_id}/waiting_rooms/settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.waitingRooms.WaitingRoom\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/waiting_rooms\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/waiting_rooms/{waiting_room_id}\",\"update\":\"PUT ~\"},\"own\":\"waiting_room_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.web3.ContentListEntry\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/web3/hostnames/{identifier}/ipfs_universal_path/content_list/entries\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/web3/hostnames/{identifier}/ipfs_universal_path/content_list/entries/{content_list_entry_identifier}\",\"update\":\"PUT ~\"},\"own\":\"content_list_entry_identifier\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.web3.Hostname\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /zones/{zone_id}/web3/hostnames\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /zones/{zone_id}/web3/hostnames/{identifier}\",\"update\":\"PATCH ~\"},\"own\":\"identifier\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.webAnalytics.Rule\":{\"kind\":\"setting\",\"ops\":{\"create\":\"POST /accounts/{account_id}/rum/v2/{ruleset_id}/rules\",\"read\":\"GET /accounts/{account_id}/rum/v2/{ruleset_id}/rules\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"delete_rules\"],\"secrets\":[]}",
  "\"cloudflare.webAnalytics.Site\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/rum/site_info\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/rum/site_info/{site_id}\",\"update\":\"PUT ~\"},\"own\":\"site_id\",\"idField\":\"site_tag\",\"named\":false,\"identity\":null,\"writeOnly\":[\"host\",\"zone_tag\"],\"secrets\":[]}",
  "\"cloudflare.workers.CronTrigger\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/workers/scripts/{script_name}/schedules\",\"read\":\"GET /accounts/{account_id}/workers/scripts/{script_name}/schedules\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"root\":\"schedules\"}",
  "\"cloudflare.workers.Deployment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/scripts/{script_name}/deployments\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/scripts/{script_name}/deployments/{deployment_id}\"},\"own\":\"deployment_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.workers.ObservabilityDestination\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/observability/destinations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/observability/destinations/{slug}\",\"update\":\"PATCH ~\"},\"own\":\"slug\",\"idField\":\"slug\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"configuration\",\"skipPreflightCheck\"],\"secrets\":[]}",
  "\"cloudflare.workers.ObservabilityIssueAutomation\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/observability/issues/automations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/observability/issues/automations/{automationId}\",\"update\":\"PUT ~\"},\"own\":\"automationId\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"afterInactivitySeconds\",\"afterOccurrences\",\"enabled\",\"name\",\"policyId\",\"service\"],\"secrets\":[],\"wrap\":\"automation\",\"listWrap\":\"automations\"}",
  "\"cloudflare.workers.ObservabilityQuery\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/observability/queries\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/observability/queries/{queryId}\",\"update\":\"PATCH ~\"},\"own\":\"queryId\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.workers.Preview\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/workers/{worker_id}/previews\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/workers/{worker_id}/previews/{preview_id}\",\"update\":\"PUT ~\"},\"own\":\"preview_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.workers.PreviewDeployment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/workers/{worker_id}/previews/{preview_id}/deployments\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/workers/{worker_id}/previews/{preview_id}/deployments/{deployment_id}\"},\"own\":\"deployment_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"modules\"],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.workers.ScriptSecret\":{\"kind\":\"collection\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/workers/scripts/{script_name}/secrets\",\"read\":\"GET /accounts/{account_id}/workers/scripts/{script_name}/secrets/{secret_name}\",\"update\":\"PUT ^\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"secret_name\",\"idField\":\"name\",\"named\":true,\"identity\":null,\"writeOnly\":[\"text\",\"key_base64\",\"key_jwk\"],\"secrets\":[]}",
  "\"cloudflare.workers.Version\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/workers/{worker_id}/versions\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/workers/{worker_id}/versions/{version_id}\"},\"own\":\"version_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"modules\"],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.workers.Worker\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/workers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/workers/{worker_id}\",\"update\":\"PUT ~\"},\"own\":\"worker_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.workersForPlatforms.DispatchNamespace\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/workers/dispatch/namespaces\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/workers/dispatch/namespaces/{dispatch_namespace}\",\"update\":\"PUT ~\"},\"own\":\"dispatch_namespace\",\"idField\":\"namespace_name\",\"named\":true,\"identity\":null,\"writeOnly\":[\"name\",\"trusted_workers\"],\"secrets\":[],\"stamps\":[\"created_on\"]}",
  "\"cloudflare.workflows.Workflow\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/workflows/{workflow_name}\",\"delete\":\"DELETE ~\",\"list\":\"GET /accounts/{account_id}/workflows\",\"read\":\"GET /accounts/{account_id}/workflows/{workflow_name}\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"concurrency\",\"default_retention\",\"limits\"],\"secrets\":[],\"stamps\":[\"created_on\",\"modified_on\"]}",
  "\"cloudflare.zeroTrust.ConnectivitySettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /accounts/{account_id}/zerotrust/connectivity_settings\",\"read\":\"GET /accounts/{account_id}/zerotrust/connectivity_settings\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zeroTrust.NetworkHostnameRoute\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/zerotrust/routes/hostname\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/zerotrust/routes/hostname/{hostname_route_id}\",\"update\":\"PATCH ~\"},\"own\":\"hostname_route_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.zeroTrust.Organization\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/access/organizations\",\"read\":\"GET /accounts/{account_id}/access/organizations\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.zeroTrust.OrganizationTrustSettings\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/access/organizations/trust_settings\",\"delete\":\"DELETE ~\",\"read\":\"GET /accounts/{account_id}/access/organizations/trust_settings\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zeroTrust.ResourceLibraryApplication\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/resource-library/applications\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/resource-library/applications/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"]}",
  "\"cloudflare.zeroTrust.RiskBehavior\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /accounts/{account_id}/zt_risk_scoring/behaviors\",\"read\":\"GET /accounts/{account_id}/zt_risk_scoring/behaviors\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zeroTrust.RiskScoringIntegration\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /accounts/{account_id}/zt_risk_scoring/integrations\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /accounts/{account_id}/zt_risk_scoring/integrations/{integration_id}\",\"update\":\"PUT ~\"},\"own\":\"integration_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"]}",
  "\"cloudflare.zones.AutoOriginTlsKex\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/settings/auto_origin_tls_kex\",\"read\":\"GET /zones/{zone_id}/settings/auto_origin_tls_kex\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.zones.CacheReserve\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/cache/cache_reserve\",\"read\":\"GET /zones/{zone_id}/cache/cache_reserve\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.zones.CacheVariants\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/cache/variants\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/cache/variants\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.zones.DnsSettings\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/dns_settings\",\"read\":\"GET /zones/{zone_id}/dns_settings\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zones.Dnssec\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/dnssec\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/dnssec\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.zones.GoogleTagGateway\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/settings/google-tag-gateway/config\",\"read\":\"GET /zones/{zone_id}/settings/google-tag-gateway/config\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zones.Hold\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/hold\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/hold\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zones.NelSetting\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/settings/nel\",\"read\":\"GET /zones/{zone_id}/settings/nel\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"modified_on\"]}",
  "\"cloudflare.zones.SecurityTxt\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/security-center/securitytxt\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/security-center/securitytxt\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"missing\":[\"\"]}",
  "\"cloudflare.zones.Tracing\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PATCH /zones/{zone_id}/observability/tracing/settings\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/observability/tracing/settings\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
  "\"cloudflare.zones.TracingRules\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"PUT /zones/{zone_id}/observability/tracing/rules\",\"delete\":\"DELETE ~\",\"read\":\"GET /zones/{zone_id}/observability/tracing/rules\",\"update\":\"PUT ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[]}",
]
// factory:end

// The factory's table, read: an operation at the read's path is written "METHOD ~" in it, and one at the path a
// create posts to "METHOD ^", which keeps the table small enough for a program.
function generatedTypes() {
  const all = JSON.parse("{" + GENERATED_TYPES.join(",") + "}")
  for (const entry of Object.values(all)) {
    const read = entry.ops.read.slice(entry.ops.read.indexOf(" ") + 1)
    const create = entry.ops.create.slice(entry.ops.create.indexOf(" ") + 1)
    for (const [name, text] of Object.entries(entry.ops)) entry.ops[name] = text.endsWith(" ~") ? text.slice(0, -1) + read : text.endsWith(" ^") ? text.slice(0, -1) + create : text
  }
  return all
}

// The parameters of a path template in a path, or null when the path is not of that template.
function matched(template, parts) {
  const pattern = template.split("/").filter((part) => part !== "")
  if (pattern.length !== parts.length) return null
  const values = {}
  for (let at = 0; at < pattern.length; at++) {
    const parameter = /^\{(.+)\}$/.exec(pattern[at])
    if (parameter !== null) values[parameter[1]] = parts[at]
    else if (pattern[at] !== parts[at]) return null
  }
  return values
}

const opParts = (text) => ({ method: text.slice(0, text.indexOf(" ")), path: text.slice(text.indexOf(" ") + 1) })

const plainItem = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// What a generated item shows: what it was given, without what the API never reports, with what it fills in.
function shown(entry, item) {
  const out = {}
  for (const [field, value] of Object.entries(item)) if (!entry.writeOnly.includes(field) && !field.startsWith("$")) out[field] = value
  return out
}

// The value at a field's path: "user.email" is a field inside another.
const valueAt = (value, path) => path.split(".").reduce((inside, step) => (plainItem(inside) ? inside[step] : undefined), value)

// What the fake fills in: a "{field}" is that field of the body, as Cloudflare reports a member's email under user.
function templated(fill, body) {
  if (typeof fill === "string") return /^\{[^}]+\}$/.test(fill) ? valueAt(body, fill.slice(1, -1)) ?? null : fill
  if (Array.isArray(fill)) return fill.map((each) => templated(each, body))
  if (plainItem(fill)) return Object.fromEntries(Object.entries(fill).map(([key, each]) => [key, templated(each, body)]))
  return fill
}

function filled(entry, body, id) {
  const out = {}
  for (const field of entry.stamps ?? []) out[field] = "2026-12-10T00:00:00Z"
  for (const field of entry.numbered ?? []) out[field] = 1765324800
  for (const field of entry.secrets) out[field] = "fake-secret-" + id
  if (entry.status !== undefined) out.status = entry.status
  return { ...out, ...templated(entry.fills ?? {}, body), ...body }
}

// How many parameters a template has: of two templates that fit a path, the one with fewer is the path's.
const looseness = (template) => (template.match(/\{/g) ?? []).length

// The generated type a request is for, and how: its item, its collection, or a delete that names its items in its
// body. Of the templates that fit the path and take the method, the one with the fewest parameters.
function routed(method, parts) {
  let best = null
  const all = generatedTypes()
  for (const [type, entry] of Object.entries(all)) {
    const read = opParts(entry.ops.read).path
    const create = opParts(entry.ops.create)
    const methods = Object.values(entry.ops).map((text) => opParts(text)).filter((op) => op.path === read).map((op) => op.method)
    const at = methods.includes(method) || (entry.kind !== "collection" && create.method === method) ? matched(read, parts) : null
    const within = entry.kind === "collection" && (method === "GET" || method === create.method) ? matched(create.path, parts) : null
    // An operation at a path of its own, neither the item's nor the collection's: a delete that names its items in
    // its body, a setting enabled at .../enable and disabled at .../disable, an update at a path of its own.
    const acts = []
    for (const name of ["create", "update", "delete"]) {
      if (entry.ops[name] === undefined || (name === "create" && entry.kind === "collection")) continue
      const op = opParts(entry.ops[name])
      if (op.path === read || op.method !== method) continue
      const values = matched(op.path, parts)
      if (values !== null) acts.push([values, op.path, name])
    }
    // A list that isn't at the path a create posts to: what is kept under its parameters.
    const list = entry.ops.list === undefined ? null : opParts(entry.ops.list).path
    const listing = list !== null && method === "GET" && list !== create.path && list !== read ? matched(list, parts) : null
    for (const [values, template, how] of [[at, read, "at"], [within ?? listing, within !== null ? create.path : list, "within"], ...acts]) {
      if (values === null) continue
      const rank = looseness(template) * 2 + (how === "at" ? 0 : 1)
      if (best === null || rank < best.rank) best = { type, entry, at: how === "at" ? values : null, within: how === "within" ? values : null, act: ["create", "update", "delete"].includes(how) ? { name: how, values } : null, rank }
    }
  }
  return best
}

// The values a request's body holds where its template has "{param}": the IDs a delete names in its body.
function picked(template, body, param) {
  if (typeof template === "string") return template === "{" + param + "}" && body !== undefined && body !== null ? [String(body)] : []
  if (Array.isArray(template)) return Array.isArray(body) ? body.flatMap((item) => picked(template[0], item, param)) : []
  if (plainItem(template)) return plainItem(body) ? Object.keys(template).flatMap((key) => picked(template[key], body[key], param)) : []
  return []
}

// The key a generated item is kept under: the path's parameters other than its own ID, then its own ID.
function keyOf(entry, values) {
  const scope = Object.entries(values).filter(([param]) => param !== entry.own).map(([, value]) => value).join("/")
  return entry.kind === "collection" ? scope + "/" + values[entry.own] : scope
}

// What a generated type answers beside its own operations: an operation a write of it answered with, which is done
// as soon as it is asked for, and a field of an item read at a path of its own.
function aside(request, state, parts) {
  if (request.method !== "GET") return null
  const all = generatedTypes()
  for (const [type, entry] of Object.entries(all)) {
    if (entry.async !== undefined && matched(opParts(entry.async.path).path, parts) !== null) {
      return ok(state, { id: parts[parts.length - 1], [entry.async.field]: entry.async.ready, completed: "2026-12-10T00:00:00Z" })
    }
    for (const [field, text] of Object.entries(entry.fieldReads ?? {})) {
      const values = matched(opParts(text).path, parts)
      if (values === null) continue
      const item = (state.generated ?? {})[type]?.[keyOf(entry, values)]
      if (item === undefined) return refused(state, 404, 10404, type + " " + keyOf(entry, values) + " not found")
      return ok(state, item[field] ?? null)
    }
  }
  return null
}

function generated(request, state, parts, given) {
  let body = given
  // Where the API takes the resource's one field as the whole body, or the resource as a list of one.
  const shaped = (entry) => {
    if (entry.root !== undefined) return { [entry.root]: Array.isArray(request.body) ? request.body : [] }
    if (entry.list === true && Array.isArray(request.body)) return plainItem(request.body[0]) ? request.body[0] : {}
    return body
  }
  // And answers with a list of one, or with the one field that is the resource.
  const answered = (entry, item) => (entry.first === true ? [item] : entry.answerRoot !== undefined ? item[entry.answerRoot] ?? [] : entry.wrap !== undefined ? { [entry.wrap]: item } : item)
  const items = state.generated ?? {}
  const beside = aside(request, state, parts)
  if (beside !== null) return beside
  const route = routed(request.method, parts)
  // A multipart body is read as its parts, each as JSON where it is JSON.
  if (String(request.headers["content-type"] ?? "").startsWith("multipart/form-data")) {
    body = {}
    for (const [name, text] of Object.entries(formParts(request))) {
      try {
        body[name] = JSON.parse(text)
      } catch {
        body[name] = text
      }
    }
  }
  for (const { type, entry, at, within, act } of route === null ? [] : [route]) {
    const create = opParts(entry.ops.create)
    if (request.method !== "GET" && request.method !== "DELETE") body = shaped(entry)
    const kept = items[type] ?? {}
    const keep = (next) => ({ ...state, generated: { ...items, [type]: next } })
    const scope = (values) => Object.entries(values).filter(([param]) => param !== entry.own).map(([, value]) => value).join("/")
    // A write of a type whose writes answer with an operation: the operation, which is done already.
    const wrote = (next, answer) => (entry.async === undefined ? ok(next, answer) : ok({ ...next, next: next.next + 1 }, { [entry.async.answers]: hex(next.next, 32) }))
    if (act !== null && act !== undefined && act.name === "delete" && entry.deleteBody !== undefined) {
      const named = picked(entry.deleteBody, request.body, entry.own)
      if (named.length === 0) return refused(state, 400, 10400, type + ": the delete names nothing to delete")
      const left = { ...kept }
      for (const id of named) delete left[scope(act.values) + "/" + id]
      return wrote(keep(left), { ids: named })
    }
    if (act !== null && act !== undefined) {
      const key = keyOf(entry, act.values)
      const found = kept[key]
      if (act.name === "delete") {
        if (found === undefined) return refused(state, 404, 10404, type + " " + key + " not found")
        return wrote(keep(without(kept, key)), { id: key })
      }
      // A create of what isn't a collection's, or an update, at a path of its own: what is there, with the body.
      if (found === undefined && (entry.kind === "collection" || (entry.kind === "upsert" && act.name === "update"))) return refused(state, 404, 10404, type + " " + key + " not found")
      const made = { ...(found ?? filled(entry, {}, key)), ...body }
      return wrote(keep({ ...kept, [key]: made }), answered(entry, shown(entry, made)))
    }
    if (at !== null) {
      const key = entry.kind === "collection" ? scope(at) + "/" + at[entry.own] : scope(at)
      const found = kept[key]
      if (request.method === "GET") {
        const item = found ?? (entry.kind === "setting" ? filled(entry, {}, key) : undefined)
        // A read of what isn't there, where the API answers that with a value of its own rather than a 404.
        if (item === undefined && entry.missing !== undefined) return ok(state, entry.missing[0])
        if (item === undefined) return refused(state, 404, 10404, type + " " + key + " not found")
        // A read that answers with the bytes of one field, and no envelope.
        if (entry.raw !== undefined) return { status: 200, headers: {}, body: String(item[entry.raw] ?? ""), state }
        return ok(state, answered(entry, shown(entry, item)))
      }
      if (request.method === "DELETE" && entry.ops.delete !== undefined) {
        if (found === undefined) return refused(state, 404, 10404, type + " " + key + " not found")
        return wrote(keep(without(kept, key)), { id: key })
      }
      const changes = (entry.ops.update !== undefined && opParts(entry.ops.update).method === request.method) || (entry.kind !== "collection" && create.method === request.method)
      if (changes) {
        if (found === undefined && entry.kind === "collection") return refused(state, 404, 10404, type + " " + key + " not found")
        const before = found ?? filled(entry, {}, key)
        // An update keeps what it doesn't send: the driver sends what an update takes, and Cloudflare keeps the rest.
        const made = { ...before, ...body }
        return wrote(keep({ ...kept, [key]: made }), answered(entry, shown(entry, made)))
      }
    }
    if (within !== null) {
      if (request.method === "GET") {
        const prefix = scope(within) + "/"
        const listed = Object.entries(kept)
          .filter(([key]) => key.startsWith(prefix))
          .map(([, item]) => shown(entry, item))
          .filter((item) => Object.entries(request.query).every(([name, value]) => ["page", "per_page", "cursor"].includes(name) || item[name] === undefined || String(item[name]) === value))
        const page = paged(state, request, listed)
        // A list whose answer holds its items under a field of its own.
        return entry.listWrap === undefined ? page : { ...page, body: { ...page.body, result: { [entry.listWrap]: page.body.result } } }
      }
      if (request.method === create.method) {
        const prefix = scope(within) + "/"
        // A PUT to a collection makes the item or replaces it: only a POST finds what is there in its way.
        const posted = request.method === "POST"
        // What tells items apart is compared as the body has it: an item keeps what it was made with.
        const told = entry.identity === null ? [] : entry.identity.map((field) => (typeof field === "string" ? field : field.body))
        if (posted && told.length > 0 && Object.entries(kept).some(([key, item]) => key.startsWith(prefix) && told.every((field) => JSON.stringify(valueAt(item, field)) === JSON.stringify(valueAt(body, field))))) {
          return refused(state, 409, 10409, type + " with this " + told.join(", ") + " already exists")
        }
        const id = entry.named ? body[entry.idField] : hex(state.next, 32)
        if (id === undefined) return refused(state, 400, 10400, type + " needs " + entry.idField)
        if (posted && kept[prefix + id] !== undefined) return refused(state, 409, 10409, type + " " + id + " already exists")
        const made = { ...filled(entry, body, id), [entry.idField]: id }
        return wrote({ ...keep({ ...kept, [prefix + id]: made }), next: state.next + 1 }, answered(entry, shown(entry, made)))
      }
    }
  }
  return null
}

export function handle(request, held) {
  const state = held.zones === undefined ? seeded() : held
  // What a test looks at by hand: what the fake holds.
  if (request.path === "/__state") return { status: 200, body: state, state }
  // Every call of the API carries a token.
  if (!String(request.headers.authorization ?? "").startsWith("Bearer ")) return refused(state, 400, 6003, "Invalid request headers")
  const parts = request.path.split("/").filter((part) => part !== "").map(decodeURIComponent)
  const body = request.body !== null && typeof request.body === "object" ? request.body : {}
  if (request.method === "GET" && parts.join("/") === "accounts") return paged(state, request, [{ id: ACCOUNT, name: "thermite-fake" }])
  if (request.method === "GET" && parts.join("/") === "user") return ok(state, { id: "0000000000000000000000000000cafe", email: "fake@thermite.test" })
  if (parts[0] === "accounts" && parts[1] !== ACCOUNT) return refused(state, 403, 10000, "Authentication error")
  // What the types written by hand use is answered first: the generated types' table is the larger to go through.
  if (parts[0] === "zones" && (parts.length <= 2 || ["dns_records", "settings", "rulesets"].includes(parts[2]) || (parts[2] === "workers" && parts[3] === "routes"))) {
    // A few settings of a zone are generated types of their own.
    const setting = parts[2] === "settings" ? generated(request, state, parts, body) : null
    return setting ?? zones(request, state, parts, body)
  }
  if (parts[0] === "accounts" && parts[2] === "cfd_tunnel") return tunnels(request, state, parts.slice(3), body)
  if (parts[0] === "accounts" && parts[2] === "workers" && parts[3] === "domains") return domains(request, state, parts.slice(4), body)
  if (parts[0] === "accounts" && parts[2] === "workers" && parts[3] === "assets" && parts[4] === "upload") return workersAssetsUpload(request, state)
  if (parts[0] === "accounts" && parts[2] === "workers" && parts[3] === "scripts" && parts.length >= 5) {
    const answered = workers(request, state, parts.slice(4), body)
    if (answered !== null) return answered
  }
  if (parts[0] === "accounts" && (parts[2] === "r2" || parts[2] === "storage" || parts[2] === "d1")) {
    const answered = storage(request, state, parts.slice(2), body)
    if (answered !== null) return answered
  }
  return generated(request, state, parts, body) ?? unrouted(state)
}