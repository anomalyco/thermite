// plan(): pure, and run for every declaration in every pass, also during an apply. It says what the schemas can't:
// which declarations Cloudflare would refuse or quietly change, as a refusal with a fix (E_PLUGIN_REFUSED, D29), and
// which outputs are known before anything is made.
//
// What a prop is made of is the schema's to say, and the engine checks it: the fields of a record's data and of a
// binding, the values of an enumerated field, where a secret goes (types.json, generated from the API's
// description). What is here is what relates one prop to another.
//
// A prop that isn't known yet, or that is a secret, is a marker here. Only what is known is checked: the rest is
// checked in the pass of the apply that knows it, before the driver is called.

import { equal, marker, plain } from "./lib/shape.js"
import { RECORD_KINDS } from "./lib/spec.js"

// The record types Cloudflare can proxy.
const PROXIABLE = ["A", "AAAA", "CNAME"]

const refuse = (message, fix) => ({ refuse: { message, fix } })
const text = (value) => typeof value === "string"
const article = (word) => (/^[AEFHILMNORSX]/.test(word) ? "an " : "a ") + word

// An output that follows a prop. It is known at plan when the prop is declared. When it isn't, the output is what
// it was for as long as nothing that replaces the resource changed.
function follows(prior, props, prop, output, replacing) {
  if (props[prop] !== undefined) return { [output]: props[prop] }
  const kept = prior !== null && plain(prior.outputs) && prior.outputs[output] !== undefined
  if (kept && replacing.every((name) => equal(prior.inputs[name], props[name]))) return { [output]: prior.outputs[output] }
  return {}
}

// A replace makes the new resource before the old one is deleted, so that what depends on it moves over first.
// Under a name the program fixes the two can't exist at once: for such a replace the old one goes first, and the
// plan says so. What the old one holds is not copied either way.
function orderOf(prior, props, replacing) {
  if (prior === null || !text(props.name) || prior.inputs.name !== props.name) return {}
  return replacing.some((prop) => !equal(prior.inputs[prop], props[prop])) ? { order: "destroy-first" } : {}
}

function record({ prior, props }) {
  const out = {}
  // A record that keeps its zone, name and type keeps its full name and whether it can be proxied.
  if (prior !== null && plain(prior.outputs) && ["zoneId", "name", "type"].every((prop) => equal(prior.inputs[prop], props[prop]))) {
    out.outputs = { fqdn: prior.outputs.fqdn, proxiable: prior.outputs.proxiable }
  }
  if (text(props.name) && props.name.trim() === "") return refuse("the record's name is empty", "write the name, or \"@\" for the zone itself")
  const type = props.type
  if (!text(type)) return out
  // A type the API doesn't have is the schema's to refuse.
  const kind = RECORD_KINDS[type]
  if (kind === undefined) return out
  if (kind.data !== null) {
    const shape = "data: { " + Object.keys(kind.data).join(", ") + " }"
    if (props.content !== undefined) return refuse(article(type) + " record takes its value as data, not as content", "write " + shape)
    if (props.data === undefined) return refuse(article(type) + " record needs data", "add " + shape)
  } else if (props.content === undefined && props.data === undefined) {
    return refuse(article(type) + " record needs content", "add content: \"...\"")
  }
  if (props.priority !== undefined && !kind.priority) {
    const inData = kind.data !== null && kind.data.priority !== undefined
    return refuse(article(type) + " record has no priority of its own", inData ? "write it in data: { priority }" : "remove priority")
  }
  if (type === "MX" && props.priority === undefined) return refuse("an MX record needs a priority", "add priority: 10")
  if (props.proxied === true && !PROXIABLE.includes(type)) {
    return refuse(article(type) + " record can't be proxied: Cloudflare proxies " + PROXIABLE.join(", ") + " records only", "remove proxied, or set it to false")
  }
  if (typeof props.ttl === "number") {
    if (!Number.isInteger(props.ttl) || (props.ttl !== 1 && (props.ttl < 30 || props.ttl > 86400))) {
      return refuse("ttl is " + props.ttl + ", and a record's TTL is 1 for automatic or 30 to 86400 seconds", "set ttl to 1, or to a whole number of seconds from 60")
    }
    // Cloudflare takes the TTL of a proxied record and answers with 1: the record would never be what the program says.
    if (props.proxied === true && props.ttl !== 1) {
      return refuse("ttl is " + props.ttl + " on a proxied record, and a proxied record's TTL is always automatic", "remove ttl, or set it to 1")
    }
  }
  return out
}

function bucket({ prior, props }) {
  if (text(props.name) && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(props.name)) {
    return refuse(
      "\"" + props.name + "\" is not a name a bucket can have",
      "use 3 to 63 lower-case letters, digits and hyphens, beginning and ending with a letter or a digit",
    )
  }
  return { ...orderOf(prior, props, ["location", "jurisdiction"]), outputs: follows(prior, props, "name", "name", ["name", "location", "jurisdiction"]) }
}

function namespace({ prior, props }) {
  if (text(props.title) && props.title.trim() === "") return refuse("the namespace's title is empty", "write a title, or leave it out and let thermite choose one")
  return { outputs: follows(prior, props, "title", "title", []) }
}

function database({ prior, props }) {
  return {
    ...orderOf(prior, props, ["primaryLocationHint", "jurisdiction"]),
    outputs: follows(prior, props, "name", "name", ["name", "primaryLocationHint", "jurisdiction"]),
  }
}

function script({ prior, props }) {
  if ((props.code === undefined) === (props.content === undefined)) {
    return refuse(
      "a Worker's code is either code, the asset of its modules, or content, the text of its one module",
      props.code === undefined ? "add code: thermite.asset(\"./worker\"), or content: \"export default { ... }\"" : "remove code or content",
    )
  }
  if (props.code !== undefined && !(marker(props.code) && props.code.$secret === undefined)) {
    return refuse("code is not an asset", "write code: thermite.asset(\"./worker\"): a file, or a folder of the Worker's modules")
  }
  if (props.assets !== undefined && !(marker(props.assets) && props.assets.$secret === undefined)) {
    return refuse("assets is not an asset", "write assets: thermite.asset(\"./assets\"): a folder of static assets")
  }
  if (props.assetsConfig !== undefined && props.assets === undefined) {
    return refuse("assetsConfig needs assets", "add assets: thermite.asset(\"./assets\"), or remove assetsConfig")
  }
  if (text(props.name) && !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(props.name)) {
    return refuse(
      "\"" + props.name + "\" is not a name a Worker can have",
      "use up to 63 lower-case letters, digits, hyphens and underscores, beginning with a letter or a digit",
    )
  }
  if (text(props.compatibilityDate) && !/^\d{4}-\d{2}-\d{2}$/.test(props.compatibilityDate)) {
    return refuse("compatibilityDate is \"" + props.compatibilityDate + "\", and a compatibility date is a day", "write it as \"2026-11-01\"")
  }
  return { outputs: follows(prior, props, "name", "name", ["name"]) }
}

function route({ props }) {
  if (text(props.pattern) && props.pattern.includes("://")) {
    return refuse("the pattern " + props.pattern + " has a scheme, and a route matches a host and a path", "write it as example.com/*")
  }
  return {}
}

function zone({ props }) {
  if (text(props.name) && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(props.name)) {
    const cleaned = props.name.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "")
    return refuse(
      "\"" + props.name + "\" is not a name a zone can have: a zone is a domain, in lower case, without a scheme and without a dot at its end",
      "write it as \"" + cleaned + "\"",
    )
  }
  return {}
}

function tunnel({ prior, props }) {
  if (text(props.name) && props.name.trim() === "") return refuse("the tunnel's name is empty", "write a name, or leave it out and let thermite choose one")
  return { outputs: follows(prior, props, "name", "name", ["configSrc"]) }
}

function config({ props }) {
  for (const rule of Array.isArray(props.ingress) ? props.ingress : []) {
    if (plain(rule) && text(rule.hostname) && (rule.hostname.includes("://") || rule.hostname.includes("/"))) {
      return refuse(
        "the hostname " + rule.hostname + " of a rule is not a name: a rule matches a hostname, and a path beside it",
        "write hostname: \"" + rule.hostname.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "") + "\", and the path as path",
      )
    }
  }
  if (text(props.catchAll) && props.catchAll.trim() === "") {
    return refuse("catchAll is empty, and it is the service a request goes to that no rule takes", "remove it, or write a service such as \"http_status:404\"")
  }
  return {}
}

const PLANS = {
  "cloudflare.zones.Zone": zone,
  "cloudflare.tunnels.Tunnel": tunnel,
  "cloudflare.tunnels.Config": config,
  "cloudflare.dns.Record": record,
  "cloudflare.r2.Bucket": bucket,
  "cloudflare.kv.Namespace": namespace,
  "cloudflare.d1.Database": database,
  "cloudflare.workers.Script": script,
  "cloudflare.workers.Route": route,
}

export function plan({ type, prior, props }) {
  const rule = PLANS[type]
  if (rule === undefined) return {}
  // A row that only holds the intent of a create that didn't finish is no resource yet.
  const before = prior !== null && plain(prior.inputs) ? prior : null
  return rule({ prior: before, props })
}
