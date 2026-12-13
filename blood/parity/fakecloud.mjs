#!/usr/bin/env node
// Local scenario API. Each project's JSON file holds the resources, seed data, mutation log
// and chaos rules. Crash replies instruct the shared plugin driver to kill the host process.
//
//   node fakecloud.mjs <port file>     serves every cloud file on one port, writing the port to <port file>
//
// A driver reaches the cloud of the file F at FAKE_CLOUD_URL = http://127.0.0.1:<port>/f/<hex of F>.
import { createServer } from "node:http"
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs"
import { dirname } from "node:path"
import { createHash } from "node:crypto"

const empty = () => ({ seq: 0, resources: {}, data: {}, secrets: {}, chaos: [], log: [], stats: { mutations: 0, reads: 0 } })
const text = (v, k) => (v !== null && typeof v === "object" && typeof v[k] === "string" ? v[k] : "")
const sha = (s) => createHash("sha256").update(s).digest("hex")
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function base36(n, width) {
  let out = n === 0 ? "" : n.toString(36)
  while (out.length < width) out = "0" + out
  return out
}

export function load(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : empty()
}

export function save(file, cloud) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file + ".tmp", JSON.stringify(cloud, null, 2))
  renameSync(file + ".tmp", file)
}

class CloudError {
  constructor(tag, message) { this.tag = tag; this.message = message; this.transient = false }
}

function resourceKey(target, kind, physical) {
  const account = text(target, "account")
  if (account === "") throw new CloudError("fake.NoTarget", "the call has no target account")
  const region = text(target, "region") || "global"
  return `${account}/${region}/${kind}/${physical}`
}

function classify(cloud, operation, input, target) {
  switch (operation) {
    case "fake:PutResource": {
      let exists = false
      try { exists = cloud.resources[resourceKey(target, text(input, "type"), text(input, "physical"))] !== undefined } catch {}
      return exists ? "update" : "create"
    }
    case "fake:PatchResource": return "update"
    case "fake:DeleteResource": return "delete"
    case "fake:GetResource": case "fake:FindResources": return "read"
    case "fake:GetSecretValue": return "secret"
    case "fake:RunEffect": return "effect"
    default: return "query"
  }
}

function log(cloud, kind, input, target) {
  const counter = ["create", "update", "delete", "effect"].includes(kind) ? "mutations" : "reads"
  cloud.stats[counter] = (cloud.stats[counter] ?? 0) + 1
  if (counter === "reads") return
  cloud.log.push({ kind, type: text(input, "type"), physical: text(input, "physical"), key: input?.meta?.key ?? null, account: text(target, "account"), region: text(target, "region") })
}

function redact(document) {
  const out = structuredClone(document)
  const hidden = Array.isArray(document.secretProps) ? document.secretProps.filter((n) => typeof n === "string") : []
  delete out.secrets
  delete out.secretProps
  if (out.props && typeof out.props === "object") for (const name of hidden) delete out.props[name]
  return out
}

function matchesWhere(document, filter) {
  if (filter === null || typeof filter !== "object" || Array.isArray(filter)) return true
  return Object.entries(filter).every(([field, expected]) => {
    let actual = document?.[field]
    if (actual === undefined) actual = document?.props?.[field]
    if (actual === undefined) actual = document?.live?.[field]
    return actual !== undefined && same(actual, expected)
  })
}

function put(cloud, input, target) {
  const kind = text(input, "type")
  const physical = text(input, "physical")
  const key = resourceKey(target, kind, physical)
  const accountPrefix = text(target, "account") + "/"
  const dot = kind.lastIndexOf(".")
  const service = dot >= 0 ? kind.slice(0, dot) : kind
  const unique = input?.unique
  if (unique && typeof unique === "object" && !Array.isArray(unique)) {
    for (const [field, value] of Object.entries(unique)) {
      const taken = Object.entries(cloud.resources).some(([other, document]) => {
        const t = text(document, "type")
        const d = t.lastIndexOf(".")
        return other !== key && other.startsWith(accountPrefix) && d >= 0 && t.slice(0, d) === service && text(document, "state") === "active" && document?.props?.[field] !== undefined && same(document.props[field], value)
      })
      if (taken) throw new CloudError("fake.NameInUse", `another ${kind} already has ${field} = ${JSON.stringify(value)}`)
    }
  }
  const props = input?.props ?? {}
  if (cloud.resources[key] === undefined) {
    cloud.seq = (cloud.seq ?? 0) + 1
    const slug = kind.split(".").pop().toLowerCase()
    cloud.resources[key] = { id: `${slug}-${base36(cloud.seq, 6)}`, type: kind, physical, account: text(target, "account"), region: text(target, "region"), state: "active", version: 0, props: {}, live: {}, secrets: {} }
  }
  const document = cloud.resources[key]
  const version = (document.version ?? 0) + 1
  document.version = version
  document.props = props
  if (input?.meta?.key !== undefined) document.key = input.meta.key
  document.secretProps = input?.secretProps ?? []
  document.state = "active"
  if (input?.live && typeof input.live === "object") {
    if (!document.live || typeof document.live !== "object") document.live = {}
    for (const [field, value] of Object.entries(input.live)) document.live[field] = value
  }
  const id = text(document, "id")
  const generated = {}
  if (!document.secrets || typeof document.secrets !== "object") document.secrets = {}
  for (const name of Array.isArray(input?.secrets) ? input.secrets : []) {
    if (typeof name !== "string") continue
    const rotate = Array.isArray(input?.rotate) && input.rotate.includes(name)
    if (document.secrets[name] === undefined || rotate) document.secrets[name] = "fakesecret_" + sha(`${id}|${name}|${version}`).slice(0, 24)
    generated[name] = document.secrets[name]
  }
  const out = redact(document)
  out.secrets = generated
  return out
}

function perform(cloud, operation, input, target) {
  for (const section of ["resources", "data", "secrets"]) if (!cloud[section] || typeof cloud[section] !== "object" || Array.isArray(cloud[section])) cloud[section] = {}
  for (const section of ["chaos", "log"]) if (!Array.isArray(cloud[section])) cloud[section] = []
  if (!cloud.stats || typeof cloud.stats !== "object") cloud.stats = { mutations: 0, reads: 0 }
  log(cloud, classify(cloud, operation, input, target), input, target)
  switch (operation) {
    case "fake:GetResource": {
      const document = cloud.resources[resourceKey(target, text(input, "type"), text(input, "physical"))]
      return document === undefined ? null : redact(document)
    }
    case "fake:FindResources": {
      const prefix = resourceKey(target, text(input, "type"), "")
      return Object.entries(cloud.resources).filter(([key, document]) => key.startsWith(prefix) && matchesWhere(document, input?.where ?? null)).map(([, document]) => redact(document))
    }
    case "fake:PutResource": return put(cloud, input, target)
    case "fake:PatchResource": {
      const key = resourceKey(target, text(input, "type"), text(input, "physical"))
      const document = cloud.resources[key]
      if (document === undefined) throw new CloudError("fake.NotFound", `no resource ${key}`)
      if (!document.live || typeof document.live !== "object" || Array.isArray(document.live)) document.live = {}
      if (input?.set && typeof input.set === "object") for (const [field, value] of Object.entries(input.set)) document.live[field] = value
      return redact(document)
    }
    case "fake:DeleteResource": {
      const key = resourceKey(target, text(input, "type"), text(input, "physical"))
      const mode = text(input, "mode")
      if (mode === "archive" || mode === "schedule") {
        const state = mode === "archive" ? "archived" : "pending-deletion"
        const document = cloud.resources[key]
        if (document === undefined) return { deleted: false }
        document.state = state
        return { deleted: true, state }
      }
      const had = cloud.resources[key] !== undefined
      delete cloud.resources[key]
      return { deleted: had }
    }
    case "fake:Query": {
      const items = Array.isArray(cloud.data[text(input, "collection")]) ? cloud.data[text(input, "collection")] : []
      return items.filter((item) => matchesWhere(item, input?.where ?? null))
    }
    case "fake:GetSecretValue": {
      const id = text(input, "id")
      const secret = cloud.secrets[id]
      if (secret === undefined) return null
      return { id, version: "version" in secret ? secret.version : "v1", fields: "fields" in secret ? secret.fields : {} }
    }
    case "fake:RunEffect": return { n: cloud.stats.mutations ?? 0 }
    case "fake:MintToken": {
      cloud.seq = (cloud.seq ?? 0) + 1
      const audience = text(input, "audience")
      return { token: "faketoken_" + sha(`${audience}|${cloud.seq}`).slice(0, 24), expiresIn: 900 }
    }
    case "fake:PutData": {
      const collection = text(input, "collection")
      if (!Array.isArray(cloud.data[collection])) cloud.data[collection] = []
      const item = input?.item ?? null
      const id = item?.id
      cloud.data[collection] = cloud.data[collection].filter((other) => id === undefined || !same(other?.id, id))
      if (input?.remove !== true) cloud.data[collection].push(item)
      return null
    }
    default: throw new CloudError("fake.UnknownOperation", `the fake cloud has no operation ${operation}`)
  }
}

/// What the matching chaos rules ask of one call (fake.rs `chaos_for`).
function chaosFor(cloud, operation, input, target) {
  const kind = classify(cloud, operation, input, target)
  const out = { latency: 0, fail: null, failAfter: false, live: null, crashBefore: false, crashAfter: false }
  const key = typeof input?.meta?.key === "string" ? input.meta.key : ""
  if (!Array.isArray(cloud.chaos)) return out
  const armed = []
  cloud.chaos.forEach((rule, index) => {
    const matcher = rule?.match ?? null
    const wants = (field, actual) => (typeof matcher?.[field] === "string" ? matcher[field] === actual : true)
    const matched = wants("kind", kind) && wants("op", operation) && wants("type", text(input, "type")) && wants("key", key) && wants("account", text(target, "account")) && wants("collection", text(input, "collection"))
    if (!matched) return
    const seen = (Number.isInteger(rule.seen) ? rule.seen : 0) + 1
    rule.seen = seen
    const every = Math.max(Number.isInteger(rule.every) ? rule.every : 1, 1)
    if (seen % every !== 0) return
    const times = Number.isInteger(rule.times) ? rule.times : 1
    const fired = Number.isInteger(rule.fired) ? rule.fired : 0
    if (times >= 0 && fired >= times) return
    rule.fired = fired + 1
    if (Number.isInteger(rule.latencyMs)) out.latency += rule.latencyMs
    if (rule.fail !== undefined) {
      out.fail = { tag: text(rule.fail, "tag"), message: text(rule.fail, "message") || `the fake cloud was told to fail this ${kind}`, transient: rule.fail?.transient === true }
      out.failAfter = rule.fail?.after === true
    }
    if (rule.live !== undefined) out.live = rule.live
    if (rule.crash === "before") out.crashBefore = true
    if (rule.crash === "after") { out.crashAfter = true; armed.push(index) }
  })
  // A failure returns before the call reaches the cloud: a crash point after the call stays armed.
  if (out.crashAfter && out.fail && !out.failAfter) {
    for (const index of armed) cloud.chaos[index].fired = (Number.isInteger(cloud.chaos[index].fired) ? cloud.chaos[index].fired : 1) - 1
    out.crashAfter = false
  }
  return out
}

/// One call of the fake API: { ok }, { error } or { crash }, and how long to wait before answering.
export function call(file, operation, input, target) {
  const before = load(file)
  const chaos = chaosFor(before, operation, input, target)
  save(file, before)
  const latency = Math.min(chaos.latency, 20000)
  if (chaos.crashBefore) return { reply: { crash: true }, latency }
  if (chaos.fail && !chaos.failAfter) return { reply: { error: chaos.fail }, latency }
  const cloud = load(file)
  let reply
  try {
    const result = perform(cloud, operation, input, target)
    if (chaos.live !== null) {
      // The cloud moved the resource's state machine while the call was being answered.
      const patched = perform(cloud, "fake:PatchResource", { type: text(input, "type"), physical: text(input, "physical"), set: chaos.live }, target)
      if (result !== null && typeof result === "object" && !Array.isArray(result)) result.live = patched.live
    }
    reply = { ok: result }
  } catch (error) {
    if (!(error instanceof CloudError)) throw error
    reply = { error: { tag: error.tag, message: error.message, transient: error.transient } }
  }
  save(file, cloud)
  if (chaos.crashAfter) return { reply: { crash: true }, latency }
  if (chaos.fail && reply.ok !== undefined) reply = { error: chaos.fail }
  return { reply, latency }
}

/// What a scenario's seed puts in the cloud before thermite ever runs (main.rs `change_cloud`).
export function seed(file, scenario) {
  const cloud = load(file)
  for (const section of ["resources", "data", "secrets"]) if (!cloud[section] || typeof cloud[section] !== "object") cloud[section] = {}
  const s = scenario.seed ?? {}
  for (const [collection, items] of Object.entries(s.data ?? {})) cloud.data[collection] = items
  for (const secret of s.secrets ?? []) cloud.secrets[secret.id ?? ""] = { version: secret.version ?? null, fields: secret.fields ?? null }
  for (const body of s.resources ?? []) {
    cloud.seq = (cloud.seq ?? 0) + 1
    const kind = body.type ?? ""
    const account = body.account ?? "111111111111"
    const region = body.region ?? "us-east-1"
    const physical = body.physical ?? ""
    const slug = kind.split(".").pop().toLowerCase()
    cloud.resources[`${account}/${region}/${kind}/${physical}`] = { id: body.id ?? `${slug}-pre${String(cloud.seq).padStart(3, "0")}`, type: kind, physical, account, region, state: "active", version: 1, props: body.props ?? {}, live: body.live ?? {}, secrets: {} }
  }
  save(file, cloud)
}

/// A change to the cloud from outside any plugin (main.rs `change_cloud`): { secret }, { data }, { live }, { props },
/// { remove } or { create }. Chaos rules aren't served here: the caller doesn't ask for them.
export function change(file, body) {
  const [kind, value] = Object.entries(body)[0]
  if (kind === "create" || kind === "secret" || kind === "data") {
    const seeded = { seed: kind === "create" ? { resources: [value] } : kind === "secret" ? { secrets: [value] } : { data: { [value.collection]: value.items } } }
    seed(file, seeded)
    return
  }
  const cloud = load(file)
  const matches = (document) => Object.entries(value).filter(([field]) => field !== "set").every(([field, expected]) =>
    (document?.[field] !== undefined && same(document[field], expected)) ||
    (document?.props?.[field] !== undefined && same(document.props[field], expected)) ||
    (document?.live?.[field] !== undefined && same(document.live[field], expected)))
  let touched = 0
  if (kind === "live" || kind === "props") {
    for (const document of Object.values(cloud.resources ?? {})) {
      if (!matches(document)) continue
      touched += 1
      if (!document[kind] || typeof document[kind] !== "object" || Array.isArray(document[kind])) document[kind] = {}
      for (const [field, v] of Object.entries(value.set ?? {})) document[kind][field] = v
    }
  } else if (kind === "remove") {
    for (const [key, document] of Object.entries(cloud.resources ?? {})) {
      if (matches(document)) { delete cloud.resources[key]; touched += 1 }
    }
  } else if (kind === "chaos") {
    cloud.chaos = value
    save(file, cloud)
    return
  } else throw new Error("unknown cloud change " + kind)
  if (touched === 0) throw new Error("no resource in the fake cloud matches " + JSON.stringify(value))
  save(file, cloud)
}

export function urlFor(port, file) {
  return `http://127.0.0.1:${port}/f/${Buffer.from(file).toString("hex")}`
}

if (process.argv[1] && process.argv[1].endsWith("fakecloud.mjs") && process.argv[2]) {
  const server = createServer((req, res) => {
    const chunks = []
    req.on("data", (c) => chunks.push(c))
    req.on("end", () => {
      const m = /^\/f\/([0-9a-f]+)\/call$/.exec(req.url ?? "")
      let reply
      let latency = 0
      if (!m) reply = { error: { tag: "fake.NotFound", message: "no cloud at " + req.url, transient: false } }
      else {
        let request = null
        try { request = JSON.parse(Buffer.concat(chunks).toString("utf8")) } catch {}
        const answered = call(Buffer.from(m[1], "hex").toString("utf8"), text(request, "operation"), request?.input ?? null, request?.target ?? null)
        reply = answered.reply
        latency = answered.latency
      }
      const body = JSON.stringify(reply)
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body), connection: "close" })
        res.end(body)
      }, latency)
    })
  })
  server.listen(0, "127.0.0.1", () => writeFileSync(process.argv[2], String(server.address().port)))
}