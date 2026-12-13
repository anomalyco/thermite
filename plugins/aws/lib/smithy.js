// An operation of an AWS service, as its Smithy model describes it (github.com/aws/api-models-aws): its input put on
// the wire in the service's protocol, and its output read back. The binary knows none of it: the factory compiles
// what a type needs of a model into its data (types.json, under driver: service, ops, shapes), and this file reads
// that data.
//
// The protocols are AWS's six: awsJson1_0 and awsJson1_1 (a JSON body and an X-Amz-Target), restJson1 and restXml
// (HTTP bindings, and a JSON or an XML body), awsQuery (a form, answered in JSON when asked) and ec2Query (a form,
// answered in XML).
//
// The compiled shapes are small: a shape is a code for a scalar ("S" text, "N" a number, "B" a boolean, "T" a
// timestamp, "L" bytes, "D" a document) or the name of an entry of the type's table:
//   { t: "s", m: { Member: { s, l, n, x, q, j, f, tf } }, x, ns }   a structure; l is where a member goes (label,
//                                                                   query, header, prefix, payload) and n its name
//                                                                   there, x its XML name, q its EC2 query name, j
//                                                                   its JSON name, f a flattened list, tf the
//                                                                   timestamp's format
//   { t: "l", i, x, f }                                             a list: its item, the item's XML name, flattened
//   { t: "m", k, v, kx, vx, f }                                     a map

import { jsonText } from "./json.js"

// A restJson1 body, sent as application/json: the standard library writes a handle that stands inside one of its
// strings as that string's content (psychoscript_std's Syntax::Json), so its handles are as deep as they are in the
// values (a JSON document a program made, inside a string of the body, is one deeper), never one string more, which
// jsonText says for the bodies AWS's JSON protocols send as application/x-amz-json-1.x, which the library doesn't read.
const bodyText = (value) => JSON.stringify(value)
import { buildXmlRaw, child, children, parseXml } from "./xml.js"

const SCALARS = ["S", "N", "B", "T", "L", "D"]

const shapeOf = (shapes, ref) => (ref === undefined || ref === null || SCALARS.includes(ref) ? ref : shapes[ref])

// ---- values --------------------------------------------------------------------------------------------------------

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

// Bytes as base64. Text is taken to be base64 already.
export function base64(value) {
  if (typeof value === "string") return value
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value)
  let out = ""
  for (let at = 0; at < bytes.length; at += 3) {
    const [a, b, c] = [bytes[at], bytes[at + 1], bytes[at + 2]]
    out += ALPHABET[a >> 2] + ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)]
    out += b === undefined ? "=" : ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]
    out += c === undefined ? "=" : ALPHABET[c & 63]
  }
  return out
}

function epoch(value) {
  if (typeof value === "number") return value
  const at = Date.parse(value)
  return Number.isFinite(at) ? at / 1000 : value
}

function iso(value) {
  if (typeof value === "string") return value
  return new Date(value * 1000).toISOString().replace(/\.000Z$/, "Z")
}

function httpDate(value) {
  return new Date(typeof value === "number" ? value * 1000 : Date.parse(value)).toUTCString()
}

// A timestamp AWS sent, as text a program reads: ISO 8601.
function readTime(value) {
  if (typeof value === "number") return new Date(value * 1000).toISOString()
  if (typeof value === "string" && /^\d+(\.\d+)?$/.test(value)) return new Date(Number(value) * 1000).toISOString()
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) return new Date(Date.parse(value)).toISOString()
  return value
}

function scalarIn(code, value, format, where) {
  if (value === null || value === undefined) return value
  if (code === "T") {
    if (format === "epoch-seconds" || (format === undefined && where === "json")) return epoch(value)
    if (format === "http-date") return httpDate(value)
    return iso(value)
  }
  if (code === "L") return base64(value)
  if (where !== "json" && typeof value === "boolean") return value ? "true" : "false"
  return value
}

function scalarOut(code, value) {
  if (value === null || value === undefined) return value
  if (code === "T") return readTime(value)
  if (code === "N" && typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value)
  if (code === "B" && typeof value === "string") return value === "true"
  return value
}

// ---- JSON ----------------------------------------------------------------------------------------------------------

export function toJson(shapes, ref, value) {
  if (value === null || value === undefined || ref === null) return value
  const shape = shapeOf(shapes, ref)
  if (typeof shape === "string" || shape === undefined) return scalarIn(shape, value, undefined, "json")
  if (shape.t === "l") return Array.isArray(value) ? value.map((item) => toJson(shapes, shape.i, item)) : value
  if (shape.t === "m") {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = toJson(shapes, shape.v, item)
    return out
  }
  const out = {}
  for (const [name, member] of Object.entries(shape.m)) {
    if (value[name] === undefined || member.l !== undefined) continue
    out[member.j ?? name] = member.s === "T" ? scalarIn("T", value[name], member.tf, "json") : toJson(shapes, member.s, value[name])
  }
  return out
}

export function fromJson(shapes, ref, value, flat) {
  if (value === null || value === undefined) return value
  if (ref === null) return {}
  const shape = shapeOf(shapes, ref)
  if (typeof shape === "string" || shape === undefined) return scalarOut(shape, value)
  if (shape.t === "l") {
    if (Array.isArray(value)) return value.map((item) => fromJson(shapes, shape.i, item))
    // XML said as JSON (the fake's): a flattened list's one item, S3's one Rule of Rules; a wrapped list's items under
    // their element, or nothing in it.
    if ((flat === true || shape.f === 1) && value !== null && (typeof value === "object" || typeof value === "string")) return [fromJson(shapes, shape.i, value)]
    if (value === "") return []
    if (value !== null && typeof value === "object" && Object.keys(value).length === 1 && Object.keys(value)[0] === (shape.x ?? "member")) {
      const inner = Object.values(value)[0]
      return (Array.isArray(inner) ? inner : [inner]).map((item) => fromJson(shapes, shape.i, item))
    }
    return value
  }
  if (shape.t === "m") {
    const out = {}
    // awsQuery answered in JSON gives a map as its entries.
    const entries = Array.isArray(value) ? value : Array.isArray(value.entry) ? value.entry : null
    if (entries !== null) for (const entry of entries) out[entry.key ?? entry.Key] = fromJson(shapes, shape.v, entry.value ?? entry.Value)
    else for (const [key, item] of Object.entries(value)) out[key] = fromJson(shapes, shape.v, item)
    return out
  }
  // (an empty element of XML said as JSON is an empty structure)
  if (value === "") return {}
  if (typeof value !== "object") return value
  const out = {}
  for (const [name, member] of Object.entries(shape.m)) {
    // (or by its XML name, as a flattened list's items are: S3's Rule of Rules)
    const found = value[member.j ?? name] ?? value[name] ?? (member.x === undefined ? undefined : value[member.x])
    if (found !== undefined) out[name] = fromJson(shapes, member.s, found, member.f === 1)
  }
  return out
}

// ---- XML -----------------------------------------------------------------------------------------------------------

// The elements of a value of a shape, under an element named "name".
function xmlOf(shapes, ref, value, name, namespace) {
  if (value === null || value === undefined) return ""
  const shape = shapeOf(shapes, ref)
  const open = (tag) => "<" + tag + (namespace === undefined ? "" : " xmlns=\"" + namespace + "\"") + ">"
  if (typeof shape === "string" || shape === undefined) return open(name) + buildXmlRaw(String(scalarIn(shape, value, undefined, "xml"))) + "</" + name + ">"
  if (shape.t === "l") {
    const items = (Array.isArray(value) ? value : [value]).map((item) => xmlOf(shapes, shape.i, item, shape.x ?? "member")).join("")
    return open(name) + items + "</" + name + ">"
  }
  if (shape.t === "m") {
    const entries = Object.entries(value).map(([key, item]) => "<entry>" + xmlOf(shapes, "S", key, shape.kx ?? "key") + xmlOf(shapes, shape.v, item, shape.vx ?? "value") + "</entry>").join("")
    return open(name) + entries + "</" + name + ">"
  }
  let inner = ""
  for (const [member, info] of Object.entries(shape.m)) {
    if (value[member] === undefined || (info.l !== undefined && info.l !== "payload")) continue
    const element = info.x ?? member
    const target = shapeOf(shapes, info.s)
    if (info.f === 1 && typeof target === "object" && target.t === "l") {
      for (const item of value[member]) inner += xmlOf(shapes, target.i, item, element)
    } else if (info.s === "T") inner += "<" + element + ">" + scalarIn("T", value[member], info.tf, "xml") + "</" + element + ">"
    else inner += xmlOf(shapes, info.s, value[member], element)
  }
  return open(name) + inner + "</" + name + ">"
}

function fromXml(shapes, ref, node, flattenedItems) {
  if (ref === null) return {}
  if ((node === null || node === undefined) && flattenedItems === undefined) return undefined
  const shape = shapeOf(shapes, ref)
  if (typeof shape === "string" || shape === undefined) return scalarOut(shape, node.text)
  if (shape.t === "l") {
    const items = flattenedItems ?? children(node, shape.x ?? "member")
    return items.map((item) => fromXml(shapes, shape.i, item))
  }
  if (shape.t === "m") {
    const out = {}
    for (const entry of flattenedItems ?? children(node, "entry")) out[child(entry, shape.kx ?? "key")?.text ?? ""] = fromXml(shapes, shape.v, child(entry, shape.vx ?? "value"))
    return out
  }
  const out = {}
  for (const [member, info] of Object.entries(shape.m)) {
    if (info.l !== undefined && info.l !== "payload") continue
    const element = info.x ?? member
    const target = shapeOf(shapes, info.s)
    if (info.f === 1 && typeof target === "object" && (target.t === "l" || target.t === "m")) {
      const items = children(node, element)
      if (items.length > 0) out[member] = fromXml(shapes, info.s, null, items)
      continue
    }
    const found = child(node, element) ?? child(node, element.charAt(0).toLowerCase() + element.slice(1))
    if (found !== null) out[member] = fromXml(shapes, info.s, found)
  }
  return out
}

// ---- query forms ---------------------------------------------------------------------------------------------------

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function formOf(shapes, ref, value, prefix, ec2, out) {
  if (value === null || value === undefined) return out
  const shape = shapeOf(shapes, ref)
  if (typeof shape === "string" || shape === undefined) {
    out.push([prefix, String(scalarIn(shape, value, undefined, "query"))])
    return out
  }
  if (shape.t === "l") {
    const items = Array.isArray(value) ? value : [value]
    if (items.length === 0 && !ec2) out.push([prefix, ""])
    items.forEach((item, at) => formOf(shapes, shape.i, item, ec2 || shape.f === 1 ? prefix + "." + (at + 1) : prefix + "." + (shape.x ?? "member") + "." + (at + 1), ec2, out))
    return out
  }
  if (shape.t === "m") {
    Object.entries(value).forEach(([key, item], at) => {
      const entry = shape.f === 1 ? prefix + "." + (at + 1) : prefix + ".entry." + (at + 1)
      out.push([entry + "." + (shape.kx ?? "key"), key])
      formOf(shapes, shape.v, item, entry + "." + (shape.vx ?? "value"), ec2, out)
    })
    return out
  }
  for (const [member, info] of Object.entries(shape.m)) {
    if (value[member] === undefined) continue
    const name = ec2 ? info.q ?? (info.x !== undefined ? capitalize(info.x) : member) : info.x ?? member
    const key = prefix === "" ? name : prefix + "." + name
    const target = shapeOf(shapes, info.s)
    if (!ec2 && info.f === 1 && typeof target === "object" && target.t === "l") {
      value[member].forEach((item, at) => formOf(shapes, target.i, item, key + "." + (at + 1), ec2, out))
    } else formOf(shapes, info.s, value[member], key, ec2, out)
  }
  return out
}

const encodeForm = (pairs) => pairs.map(([name, value]) => encodeURIComponent(name) + "=" + encodeURIComponent(value)).join("&")

// ---- HTTP bindings ---------------------------------------------------------------------------------------------------

function labelled(uri, shapes, inputShape, input) {
  const [path, query] = uri.split("?")
  const filled = path.replace(/\{([^}+]+)(\+?)\}/g, (_, name, greedy) => {
    const member = Object.entries(inputShape?.m ?? {}).find(([member, info]) => info.l === "label" && (info.n ?? member) === name)
    const value = member === undefined ? undefined : input[member[0]]
    if (value === undefined || value === null) throw new Error("the label " + name + " of " + uri + " has no value")
    const text = String(value)
    return greedy === "+" ? text.split("/").map(encodeURIComponent).join("/") : encodeURIComponent(text)
  })
  const literal = []
  for (const part of (query ?? "").split("&")) {
    if (part === "") continue
    const at = part.indexOf("=")
    literal.push(at < 0 ? [part, ""] : [part.slice(0, at), part.slice(at + 1)])
  }
  return { path: filled, literal }
}

// A request of a REST protocol: { method, path, query, headers, body, contentType }.
function restRequest(service, op, shapes, input) {
  const inputShape = shapeOf(shapes, op.i)
  const { path, literal } = labelled(op.h.u, shapes, inputShape, input)
  const query = [...literal]
  const headers = {}
  let payload
  const body = {}
  let hasBody = false
  for (const [member, info] of Object.entries(inputShape?.m ?? {})) {
    const value = input[member]
    if (value === undefined || value === null) continue
    if (info.l === "query") {
      const target = shapeOf(shapes, info.s)
      if (typeof target === "object" && target.t === "l") for (const item of value) query.push([info.n, String(scalarIn(target.i, item, info.tf, "query"))])
      else query.push([info.n, String(scalarIn(info.s, value, info.tf, "query"))])
    } else if (info.l === "qmap") for (const [name, item] of Object.entries(value)) query.push([name, String(item)])
    else if (info.l === "header") {
      const target = shapeOf(shapes, info.s)
      headers[info.n.toLowerCase()] = typeof target === "object" && target.t === "l" ? value.join(",") : String(info.s === "T" ? scalarIn("T", value, info.tf ?? "http-date", "header") : value)
    } else if (info.l === "prefix") for (const [name, item] of Object.entries(value)) headers[(info.n + name).toLowerCase()] = String(item)
    else if (info.l === "payload") payload = { member, info, value }
    else if (info.l !== "label") {
      body[member] = value
      hasBody = true
    }
  }
  let text = ""
  let contentType
  if (payload !== undefined) {
    const target = shapeOf(shapes, payload.info.s)
    if (typeof target === "object" && target.t === "s") {
      if (service.p === "restXml") {
        text = xmlOf(shapes, payload.info.s, payload.value, payload.info.x ?? target.x ?? payload.member, target.ns ?? service.ns)
        contentType = "application/xml"
      } else {
        text = bodyText(toJson(shapes, payload.info.s, payload.value))
        contentType = "application/json"
      }
    } else {
      text = payload.info.s === "L" && typeof payload.value !== "string" ? payload.value : String(payload.value)
      contentType = payload.info.s === "S" ? "text/plain" : "application/octet-stream"
    }
  } else if (hasBody) {
    if (service.p === "restXml") {
      text = xmlOf(shapes, op.i, body, inputShape.x ?? op.n + "Request", inputShape.ns ?? service.ns)
      contentType = "application/xml"
    } else {
      text = bodyText(toJson(shapes, op.i, body))
      contentType = "application/json"
    }
  } else if (service.p === "restJson1" && ["POST", "PUT", "PATCH"].includes(op.h.m)) {
    text = "{}"
    contentType = "application/json"
  }
  if (contentType !== undefined && headers["content-type"] === undefined) headers["content-type"] = contentType
  // API Gateway answers in HAL (a list under _embedded) unless it is asked for JSON, as its SDKs ask.
  if (service.p === "restJson1" && service.e === "apigateway" && headers.accept === undefined) headers.accept = "application/json"
  return { method: op.h.m, path, query, headers, body: text }
}

function restOutput(service, op, shapes, response, text) {
  const shape = shapeOf(shapes, op.o)
  if (shape === undefined || shape === null) return {}
  const out = {}
  let bodyMembers = false
  for (const [member, info] of Object.entries(shape.m)) {
    if (info.l === "header") {
      const value = response.headers.get(info.n)
      if (value !== null) out[member] = scalarOut(info.s, value)
    } else if (info.l === "prefix") {
      const found = {}
      for (const [name, value] of response.headers) if (name.toLowerCase().startsWith(info.n.toLowerCase())) found[name.slice(info.n.length)] = value
      out[member] = found
    } else if (info.l === "status") out[member] = response.status
    else if (info.l === "payload") {
      const target = shapeOf(shapes, info.s)
      if (typeof target === "object" && target.t === "s") {
        if (text.trim() !== "") out[member] = service.p === "restXml" && !text.trim().startsWith("{") ? fromXml(shapes, info.s, parseXml(text)) : fromJson(shapes, info.s, JSON.parse(text))
      } else out[member] = text
    } else bodyMembers = true
  }
  if (bodyMembers && text.trim() !== "") {
    const parsed = service.p === "restXml" && !text.trim().startsWith("{") ? fromXml(shapes, op.o, parseXml(text)) : fromJson(shapes, op.o, JSON.parse(text))
    for (const [member, value] of Object.entries(parsed)) if (out[member] === undefined && shape.m[member].l === undefined) out[member] = value
  }
  return out
}

// ---- calling an operation --------------------------------------------------------------------------------------------

// The prefix of the host an operation is sent to, where its model says one (smithy.api#endpoint): S3 Control's
// "{AccountId}.", IoT SiteWise's "api." and "data.", Location's "cp.maps.". A label in it is the input's member of
// that name (smithy.api#hostLabel), which has to be a label of a host.
function hostPrefixOf(op, input) {
  if (op.hp === undefined) return undefined
  return op.hp.replace(/\{([^}]+)\}/g, (_, member) => {
    const value = input?.[member]
    if (value === undefined || value === null || !/^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/.test(String(value))) throw new Error("the host label " + member + " of " + op.n + " is " + JSON.stringify(value ?? null) + ", which isn't a label of a host")
    return String(value)
  })
}

// Calls one operation with its input (members as the model names them) and resolves with its output, read back the
// same way. "api" is lib/client.js's connection: it finds the endpoint, signs, sends and retries.
export async function invoke(api, service, op, shapes, input = {}, given = {}) {
  const protocol = service.p
  const options = op.hp === undefined ? given : { ...given, hostPrefix: hostPrefixOf(op, input) }
  if (protocol === "awsJson1_0" || protocol === "awsJson1_1") {
    const request = {
      method: "POST",
      path: "/",
      query: [],
      headers: { "content-type": "application/x-amz-json-" + (protocol === "awsJson1_0" ? "1.0" : "1.1"), "x-amz-target": service.t + "." + op.n },
      body: jsonText(toJson(shapes, op.i, input) ?? {}),
    }
    const { text } = await api.send(service, op.n, request, options)
    return text.trim() === "" ? {} : fromJson(shapes, op.o, JSON.parse(text))
  }
  if (protocol === "awsQuery" || protocol === "ec2Query") {
    const ec2 = protocol === "ec2Query"
    const pairs = [["Action", op.n], ["Version", service.v], ...formOf(shapes, op.i, input, "", ec2, [])]
    const headers = { "content-type": "application/x-www-form-urlencoded; charset=utf-8" }
    if (!ec2) headers.accept = "application/json"
    const { text } = await api.send(service, op.n, { method: "POST", path: "/", query: [], headers, body: encodeForm(pairs) }, options)
    if (text.trim() === "") return {}
    // An answer in JSON is read as JSON, whatever the protocol: the plugin's fake answers that way.
    if (ec2) return (text.trim().startsWith("{") ? fromJson(shapes, op.o, JSON.parse(text)) : fromXml(shapes, op.o, parseXml(text))) ?? {}
    const parsed = JSON.parse(text)
    const answer = parsed[op.n + "Response"] ?? parsed
    return fromJson(shapes, op.o, answer[op.n + "Result"] ?? {}) ?? {}
  }
  if (protocol === "restJson1" || protocol === "restXml") {
    const request = restRequest(service, op, shapes, input)
    // An operation that wants its body's checksum (S3's configurations) gets SHA-256's: MD5 is not in crypto.subtle.
    if (op.ck === 1) {
      request.headers["x-amz-sdk-checksum-algorithm"] = "SHA256"
      request.headers["x-amz-checksum-sha256"] = base64(await crypto.subtle.digest("SHA-256", typeof request.body === "string" ? new TextEncoder().encode(request.body) : request.body))
    }
    const { text, response } = await api.send(service, op.n, request, { ...options, bucket: service.k === "s3" ? input.Bucket : undefined })
    // An absence check needs the exact JSON page: normalizing an empty string to [] or dropping a malformed
    // continuation token would turn an ambiguous answer into proof of absence.
    if (options.strictPage) {
      if (protocol !== "restJson1" || response.status !== 200) throw new Error("expected a complete JSON page")
      return JSON.parse(text)
    }
    return restOutput(service, op, shapes, response, text)
  }
  throw new Error("the aws plugin can't speak the protocol " + protocol + " of " + service.k)
}
