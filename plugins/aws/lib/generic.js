// The types the factory generated (scripts/factory), on one driver: each resource through its own service's API, from
// the data under "driver" in its entry of types.json. The data says which operations of the service's Smithy model
// make the resource, read it, change it and delete it, how each of their members is filled, and where in their
// answers each prop and output is. What a resource needs beyond that data is a patch to the generated layer
// (factory/aws/patches), never handling here for one resource.
//
// The data:
//   service, ops, shapes   the operations and their shapes, compiled from the model (lib/smithy.js reads them)
//   id                     the expressions whose values, joined by "|", are the physical ID
//   name                   the prop thermite fills with the name it chose when the program leaves it out
//   create, after          the operation that makes it, and those that set what it doesn't take, each when one of
//                          its props is declared
//   read, reads            the operation that reads it, "at" where in the answer the resource is, the props and
//                          outputs there; and other reads whose answers say more
//   update                 operations that change it in place, each with the props it changes
//   tags                   how tags are put, taken off and read
//   delete                 the operation that deletes it, and what has to go before and after it
//   recover                how to find, by its name, what a create that never answered made, where AWS chose its ID
//   mark                   the tag that a create puts the name thermite chose in, for "recover" to find it by
//   settle                 { path, busy, gone }: the status a create and an update wait out, and the ones that are gone
//                          (the path may say a codec, and a gone value be a template: what a delete that puts a
//                          default leaves, a topic's default policy as JSON)
//   retry                  on any operation's section: the errors it is sent again after, for how long
//   waiters                Smithy waiters run after a create, an update and a delete
//   missing                the error codes of a read that mean the resource isn't there
//   consistency            how long, in ms, a read after a create may not find it yet, or after an update not show it
//   props                  prop -> { tree, writeOnly, unordered }: the respelling of its fields to the wire, and whether
//                          AWS keeps a list of it in an order of its own
//
// An expression, in "in": "prop" or "prop.field", with ":codec" after it; "$name", "$id", "$id.0", "$out.Member",
// "$item.Member", "$key", "$value", "$physical" (the name thermite chose), "$nonce" (the create's, D45: a client token
// that answers, sent again after a crash, what the first create made), "=text"; { map: { key: expression } };
// { list: [expression] }; { value: any }. In a path's [Field=...]: "$id.0", "$prop.subnetId".
// A path, in "at", "props" and "outputs": "Member.Member", "Member[0]", "Member[Field=$id.0]", with ":codec" after
// it. The codecs are tags, tagsLower (a map as [{ Key, Value }] and back), pairs (a map as [{ Name, Value }]), values
// (a list as [{ Value }]), json and urljson (a document as text), string, number, bool, list, basename (the last part
// of a path: Route 53's /hostedzone/Z1 is Z1), trimdot and fqdn (a domain without its last dot, and with it), and the
// coercions of a shape Pulumi spells another way than AWS: one (a list of one is AWS's structure), keyed-<field> (a
// list of records is AWS's map by that field), wrap-<member> (a structure is AWS's union of that member), jsontext
// (JSON text is what AWS takes as a structure or a list), pairs-<key>-<value> (a map is AWS's list of pairs of those
// names), utf8b64 (text is AWS's bytes, base64 on the wire), itemTags (tags as CloudFront's structure of Items), commas
// (a list as text between commas), items-<field> (a list of text is AWS's list of records of that field),
// nest-<member>-<field>,<field> (fields of a record are AWS's inside its member), inlist (a record is AWS's list of
// one), unwrap-<member> (a record of one member is AWS's member), numtext (text is AWS's number),
// kind-<member>-<Member>=<value>,... (a record AWS says the kind of by a
// member, from the member it holds) and enum-<Pulumi's>=<AWS's>,... (a value each says its own way). A codec inside a prop is on its node of the prop's respelling (lib/shape.js).
//
// Every change observes, then ensures (D23): a create of a resource the program names looks first, an update reads
// what is live and sends only what differs, and an update whose resource is gone says so (E_RESOURCE_GONE).

import { coded, typed } from "./client.js"
import { base64, invoke } from "./smithy.js"
import { declaredBy, fromWire, like, marker, parsedIfJson, plain, same, toWire } from "./shape.js"

const SEPARATOR = "|"

// ---- expressions and paths -------------------------------------------------------------------------------------------

function encode(value, codec) {
  if (value === undefined || value === null || codec === undefined) return value
  // A list of records that AWS keeps as a map by one of their fields (Access Analyzer's filter, by criteria).
  if (codec.startsWith("keyed-")) {
    const field = codec.slice(6)
    if (!Array.isArray(value)) return value
    return Object.fromEntries(value.map((item) => {
      const { [field]: key, ...rest } = item ?? {}
      return [key, rest]
    }))
  }
  // A structure that AWS keeps as a union of one member (Clean Rooms' tableReference, under glue).
  if (codec.startsWith("wrap-")) return { [codec.slice(5)]: value }
  // A structure of one member that AWS keeps as that member (a CodeBuild webhook's filter group, its filters).
  if (codec.startsWith("unwrap-")) return plain(value) ? value[codec.slice(7)] : value
  // A map AWS keeps as a list of pairs of its own names (CloudFormation's Parameters, [{ ParameterKey, ParameterValue }]).
  if (codec.startsWith("pairs-")) {
    const [, key, field] = codec.split("-")
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value
    return Object.entries(value).map(([name, item]) => ({ [key]: name, [field]: String(item) }))
  }
  // A value Pulumi says one way and AWS another (a load balancer's internal, true, is its Scheme internal):
  // enum-<Pulumi's>=<AWS's>,<Pulumi's>=<AWS's>.
  if (codec.startsWith("enum-")) {
    const pairs = codec.slice(5).split(",").map((pair) => pair.split("="))
    return pairs.find(([ours]) => ours === String(value))?.[1] ?? value
  }
  // A list of text AWS keeps as records of one field (Direct Connect's route filter prefixes, [{ cidr }]).
  if (codec.startsWith("items-")) {
    const field = codec.slice(6)
    return Array.isArray(value) ? value.map((item) => (plain(item) ? item : { [field]: item })) : value
  }
  // The member that says which of a record's members it holds, where Pulumi says it by the member alone (a listener
  // rule's condition, Field host-header beside its HostHeaderConfig): kind-<member>-<Member>=<value>,<Member>=<value>.
  if (codec.startsWith("kind-")) {
    const rest = codec.slice(5)
    const member = rest.slice(0, rest.indexOf("-"))
    if (!plain(value) || value[member] !== undefined) return value
    for (const pair of rest.slice(rest.indexOf("-") + 1).split(",")) {
      const [key, kind] = pair.split("=")
      if (value[key] !== undefined) return { [member]: kind, ...value }
    }
    return value
  }
  // Fields of a record that AWS keeps in a record inside it (a CodePipeline action's category, owner, provider and
  // version, in its actionTypeId): nest-<member>-<field>,<field>.
  if (codec.startsWith("nest-")) {
    const [, member, list] = codec.split("-")
    if (!plain(value)) return value
    const fields = list.split(",")
    const out = {}
    const inner = {}
    for (const [key, item] of Object.entries(value)) (fields.includes(key) ? inner : out)[key] = item
    if (Object.keys(inner).length > 0) out[member] = { ...(plain(value[member]) ? value[member] : {}), ...inner }
    return out
  }
  switch (codec) {
    // A record Pulumi keeps where AWS keeps a list of one (a CodePipeline stage's condition, its conditions).
    case "inlist":
      return Array.isArray(value) ? value : [value]
    // Text Pulumi takes where AWS takes a number (GuardDuty's greaterThan).
    case "numtext":
      return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value
    // A list of one that AWS keeps as one structure (AppFabric's tenants, its tenant).
    case "one":
      return Array.isArray(value) ? value[0] : value
    // Text Pulumi takes where AWS takes bytes (a CloudFront function's code): its UTF-8, as base64.
    case "utf8b64":
      return typeof value === "string" ? base64(new TextEncoder().encode(value)) : value
    // JSON text Pulumi takes where AWS takes what it says (ECS's containerDefinitions).
    case "jsontext":
      if (typeof value !== "string") return value
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    case "tags":
      return Object.entries(value).map(([Key, Value]) => ({ Key, Value }))
    case "tagsLower":
      return Object.entries(value).map(([key, item]) => ({ key, value: item }))
    // A list AWS takes as text, its items between commas (Auto Scaling's VPCZoneIdentifier).
    case "commas":
      return Array.isArray(value) ? value.join(",") : value
    // CloudFront's: a structure of Items.
    case "itemTags":
      return { Items: Object.entries(value).map(([Key, Value]) => ({ Key, Value })) }
    case "kmsTags":
      return Object.entries(value).map(([TagKey, TagValue]) => ({ TagKey, TagValue }))
    case "json":
      return typeof value === "string" ? value : JSON.stringify(value)
    case "string":
      return typeof value === "string" ? value : typeof value === "object" ? JSON.stringify(value) : String(value)
    case "list":
      return Array.isArray(value) ? value : [value]
    case "keys":
      return (Array.isArray(value) ? value : [value]).map((Key) => ({ Key }))
    case "query":
      return Object.entries(value).map(([key, item]) => encodeURIComponent(key) + "=" + encodeURIComponent(item)).join("&")
    case "filters":
      return Object.entries(value).map(([Name, values]) => ({ Name, Values: (Array.isArray(values) ? values : [values]).map(String) }))
    case "bool":
      return value === true || value === "true"
    case "number":
      return Number(value)
    case "pairs":
      return Object.entries(value).map(([Name, item]) => ({ Name, Value: String(item) }))
    case "values":
      return (Array.isArray(value) ? value : [value]).map((Value) => ({ Value: String(Value) }))
    case "basename":
      return String(value).split("/").pop()
    case "arnid":
      return String(value).split(/[:/]/).pop()
    case "fqdn": {
      const text = String(value).toLowerCase()
      return text.endsWith(".") ? text : text + "."
    }
    case "host":
      return String(value).replace(/^https?:\/\//, "").replace(/\/$/, "")
    default:
      throw new Error("the aws plugin has no codec " + codec)
  }
}

function decode(value, codec) {
  if (value === undefined || value === null || codec === undefined) return value
  if (codec.startsWith("keyed-")) {
    const field = codec.slice(6)
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value
    return Object.entries(value).map(([key, rest]) => ({ [field]: key, ...(rest ?? {}) }))
  }
  if (codec.startsWith("wrap-")) return value?.[codec.slice(5)]
  if (codec.startsWith("unwrap-")) return { [codec.slice(7)]: value }
  if (codec.startsWith("pairs-")) {
    const [, key, field] = codec.split("-")
    if (!Array.isArray(value)) return value
    return Object.fromEntries(value.filter((item) => item?.[key] !== undefined).map((item) => [item[key], item[field]]))
  }
  if (codec.startsWith("items-")) {
    const field = codec.slice(6)
    return Array.isArray(value) ? value.map((item) => (plain(item) && item[field] !== undefined ? item[field] : item)) : value
  }
  // (what the kind's member says is the record's, read back as it is)
  if (codec.startsWith("kind-")) return value
  if (codec.startsWith("enum-")) {
    const found = codec.slice(5).split(",").map((pair) => pair.split("=")).find(([, theirs]) => theirs === String(value))?.[0]
    return found === undefined ? value : found === "true" ? true : found === "false" ? false : found
  }
  if (codec.startsWith("nest-")) {
    const [, member, list] = codec.split("-")
    if (!plain(value) || !plain(value[member])) return value
    const fields = list.split(",")
    const { [member]: inner, ...out } = value
    const rest = {}
    for (const [key, item] of Object.entries(inner)) {
      if (fields.includes(key)) out[key] = item
      else rest[key] = item
    }
    if (Object.keys(rest).length > 0) out[member] = rest
    return out
  }
  switch (codec) {
    case "inlist":
      return Array.isArray(value) ? value[0] : value
    case "numtext":
      return typeof value === "number" ? String(value) : value
    case "one":
      return Array.isArray(value) ? value : [value]
    case "utf8b64":
      return typeof value === "string" ? fromBase64(value) : value
    case "commas":
      return typeof value === "string" ? value.split(",").filter((item) => item !== "") : value
    case "jsontext":
      return typeof value === "string" ? value : JSON.stringify(value)
    case "itemTags":
    case "tags":
    case "tagsLower":
    case "kmsTags": {
      if (codec === "itemTags" && value !== null && typeof value === "object" && !Array.isArray(value)) value = value.Items ?? []
      if (!Array.isArray(value)) return value
      const out = {}
      for (const tag of value) out[tag.Key ?? tag.key ?? tag.TagKey] = tag.Value ?? tag.value ?? tag.TagValue
      return out
    }
    case "json":
      return parsedIfJson(value)
    case "urljson":
      return parsedIfJson(typeof value === "string" ? decodeURIComponent(value) : value)
    case "number":
      return typeof value === "string" && value.trim() !== "" ? Number(value) : value
    case "bool":
      return typeof value === "string" ? value === "true" : value
    case "string":
      return typeof value === "string" ? value : String(value)
    case "list":
      return value
    case "enabled":
      return value === "ENABLED" || value === "ENABLING" || value === "Enabled"
    case "pairs": {
      if (!Array.isArray(value)) return value
      const out = {}
      for (const pair of value) out[pair.Name ?? pair.name] = pair.Value ?? pair.value
      return out
    }
    case "values":
      return Array.isArray(value) ? value.map((item) => item?.Value ?? item) : value
    case "basename":
      return String(value).split("/").pop()
    case "trimdot":
      return typeof value === "string" && value.endsWith(".") ? value.slice(0, -1) : value
    case "https":
      return typeof value === "string" && !/^https?:\/\//.test(value) ? "https://" + value : value
    default:
      throw new Error("the aws plugin has no codec " + codec)
  }
}

// Base64 back to the text it is the UTF-8 of; text that isn't base64 is what it is.
function fromBase64(text) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) return text
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  const bytes = []
  for (let at = 0; at < text.length; at += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => alphabet.indexOf(text[at + k]))
    bytes.push((a << 2) | (b >> 4))
    if (c >= 0) bytes.push(((b & 15) << 4) | (c >> 2))
    if (d >= 0) bytes.push(((c & 3) << 6) | d)
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

function split(text) {
  const at = text.lastIndexOf(":")
  return at < 0 || text.slice(at + 1).includes(".") ? [text, undefined] : [text.slice(0, at), text.slice(at + 1)]
}

// A path into a value: Member.Member, Member[0], Member[Field=$id.0], Member[$id.0] (a map's entry).
export function walk(value, path, ctx) {
  if (path === "" || path === "." || path === undefined) return value
  let current = value
  const steps = path.match(/[^.[\]]+|\[[^\]]*\]/g) ?? []
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index]
    if (current === undefined || current === null) return undefined
    // A projection: the rest of the path of every item.
    if (step === "[]") {
      if (!Array.isArray(current)) return undefined
      const rest = steps.slice(index + 1).join(".").replace(/\.\[/g, "[")
      return current.map((item) => walk(item, rest, ctx)).filter((item) => item !== undefined)
    }
    if (step.startsWith("[")) {
      const inner = step.slice(1, -1)
      if (/^\d+$/.test(inner)) current = Array.isArray(current) ? current[Number(inner)] : undefined
      // [$id.0]: a map's entry by the part of the ID it is keyed by (SES's VerificationAttributes, by the identity)
      else if (inner.startsWith("$") && !inner.includes("=")) current = plain(current) ? current[resolveText(inner, ctx)] : undefined
      else {
        // [Name=$id.1&Type=$id.2]: the item whose fields are all of them; [CallerReference^=$physical], one whose
        // field starts with it and a hyphen.
        const conditions = inner.split("&").map((condition) => {
          const [field, wanted] = condition.split("=")
          return [field.replace(/\^$/, ""), String(resolveText(wanted, ctx)), field.endsWith("^")]
        })
        // A field may be a path into the item (CachePolicy.CachePolicyConfig.Name).
        const at = (item, field) => (field.includes(".") ? walk(item, field, ctx) : item?.[field])
        const fits = (item, [field, expected, prefix]) => (prefix ? String(at(item, field)).startsWith(expected + "-") : String(at(item, field)) === expected)
        current = Array.isArray(current) ? current.find((item) => conditions.every((condition) => fits(item, condition))) : undefined
      }
    } else current = current[step]
  }
  return current
}

function resolveText(text, ctx) {
  // A template's part may say a codec: {prop.url:host}. "{{" and "}}" are braces of the text (a policy's JSON).
  if (text.startsWith("~")) {
    return text.slice(1).replace(/\{\{|\}\}|\{([^{}]+)\}/g, (found, inner) => {
      if (found === "{{") return "{"
      if (found === "}}") return "}"
      const [path, codec] = inner.includes(":") ? inner.split(":") : [inner, undefined]
      return String(encode(resolveText("$" + path, ctx), codec) ?? "")
    })
  }
  if (text === "$region") return ctx.region
  if (text === "$account") return ctx.account
  if (text.startsWith("$id")) {
    const part = text.slice(3).replace(/^\./, "")
    return part === "" ? ctx.id.join(SEPARATOR) : ctx.id[Number(part)]
  }
  if (text === "$name") return ctx.name
  if (text === "$physical") return ctx.physical
  if (text === "$nonce") return ctx.nonce
  if (text === "$now") return String(Date.now())
  // (a field of a prop by its path: $prop.export.name)
  if (text.startsWith("$prop.")) return walk(ctx.props, text.slice(6), ctx)
  if (text.startsWith("=")) return text.slice(1)
  return text
}

// The value of an expression, or undefined when what it reads isn't declared.
function evaluate(expression, ctx, driver) {
  if (expression === null || expression === undefined) return undefined
  if (typeof expression === "object") {
    // (a literal only when a prop is declared: { when: "serverSideEncryption", value: "KMS" })
    if (expression.when !== undefined && ctx.props[expression.when] === undefined) return undefined
    if (expression.unlessRegion !== undefined && ctx.region === expression.unlessRegion) return undefined
    if (expression.value !== undefined) return expression.value
    if (expression.first !== undefined) {
      for (const inner of expression.first) {
        const value = evaluate(inner, ctx, driver)
        if (value !== undefined) return value
      }
      return undefined
    }
    if (expression.from !== undefined) {
      // A list of records, each respelled field by field: { from: "attributes", items: { AttributeName: "name" } }.
      const list = ctx.props[expression.from]
      if (list === undefined) return undefined
      if (expression.codec !== undefined) return encode(list, expression.codec)
      return (Array.isArray(list) ? list : [list]).map((item) => {
        const out = {}
        for (const [member, field] of Object.entries(expression.items)) {
          const value = field.startsWith("=") ? field.slice(1) : item?.[field.split(":")[0]]
          if (value !== undefined) out[member] = encode(value, field.includes(":") ? field.slice(field.indexOf(":") + 1) : undefined)
        }
        return out
      })
    }
    if (expression.map !== undefined) {
      const out = {}
      for (const [key, inner] of Object.entries(expression.map)) {
        const value = evaluate(inner, ctx, driver)
        if (value !== undefined) out[key] = value
      }
      return Object.keys(out).length === 0 && expression.empty !== true ? undefined : out
    }
    if (expression.list !== undefined) {
      const items = expression.list.map((inner) => evaluate(inner, ctx, driver)).filter((item) => item !== undefined)
      return items.length === 0 ? undefined : items
    }
    return undefined
  }
  // A literal is all text: "=tag:thermite:name" has no codec. A template too: "~arn:aws:cloudwatch:{region}:...".
  if (expression.startsWith("=")) return expression.slice(1)
  if (expression.startsWith("~")) return resolveText(expression, ctx)
  const [path, codec] = split(expression)
  if (path === "$name") return encode(ctx.name, codec)
  if (path === "$physical") return ctx.physical
  if (path === "$nonce") return ctx.nonce
  if (path === "$region") return ctx.region
  if (path === "$account") return ctx.account
  if (path.startsWith("$file.")) return ctx.files?.[path.slice(6)]
  if (path.startsWith("$id")) return encode(resolveText(path, ctx), codec)
  if (path.startsWith("$out.")) return encode(walk(ctx.out, path.slice(5), ctx), codec)
  if (path.startsWith("$item")) return encode(walk(ctx.item, path.slice(6), ctx), codec)
  if (path === "$key") return ctx.key
  if (path === "$value") return encode(ctx.value, codec)
  if (path === "$untag") return ctx.untag
  if (path === "$tags") return encode(ctx.tags, codec)
  if (path.startsWith("=")) return path.slice(1)
  const [prop, ...rest] = path.split(".")
  let value = ctx.props[prop]
  if (prop === driver.name && value === undefined) value = ctx.name
  if (value === undefined) return undefined
  // A field of a prop is the program's field, named as the program names it; a whole prop is respelled.
  value = rest.length > 0 ? walk(value, rest.join("."), ctx) : toWire(value, driver.props?.[prop]?.tree, encode)
  return encode(value, codec)
}

function inputOf(section, ctx, driver) {
  const out = {}
  for (const [member, expression] of Object.entries(section.in ?? {})) {
    const value = evaluate(expression, ctx, driver)
    if (value !== undefined) setPath(out, member, value)
  }
  return out
}

function setPath(target, path, value) {
  const parts = path.split(".")
  let current = target
  for (const part of parts.slice(0, -1)) current = current[part] ??= {}
  current[parts[parts.length - 1]] = value
}

const call = (api, driver, section, input) => invoke(api, driver.service, driver.ops[section.op], driver.shapes, tokened(driver, section.op, input))

// An idempotency token the operation takes and the data doesn't fill (Secrets Manager's ClientRequestToken, which it
// requires): a fresh one a call, as the SDKs do, so that the client's retries of the call are the same request.
function tokened(driver, opName, input) {
  let out = input
  for (const [member, info] of Object.entries(driver.shapes[driver.ops[opName]?.i]?.m ?? {})) {
    if (info.it === 1 && input[member] === undefined) out = { ...out, [member]: uuid() }
  }
  return out
}

function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20)
}

const isMissing = (driver, error, extra = []) => error.tag === "aws.NotFound" || [...(driver.missing ?? []), ...extra].includes(error.awsCode)

// Some services hide a missing parent behind a permission error. Only a complete list, made through the same
// account's connection in the same region, can disambiguate it. Any doubt leaves the original denial intact.
async function confirmedMissing(api, driver, section, ctx, error) {
  const check = driver.confirmMissing
  if (check === undefined || error.awsCode !== check.code) return isMissing(driver, error, section.missing)
  if (section !== driver.read && section !== driver.delete) return false
  const name = ctx.id[0]
  if (!api.account || !api.region || !name) return false
  const seen = new Set()
  let token
  try {
    for (;;) {
      const input = token === undefined ? {} : { NextToken: token }
      const page = await invoke(api, driver.service, driver.ops[check.op], driver.shapes, input, { strictPage: true })
      const entries = page[check.list]
      if (!Array.isArray(entries)) return false
      for (const entry of entries) {
        const key = entry?.[check.key]
        if (typeof key !== "string" || !key.trim() || key === name) return false
        const arn = entry[check.arn]
        if (arn !== undefined && arn !== resolveText(check.expectedArn, { ...ctx, id: [key] })) return false
      }
      token = page.NextToken
      if (token === undefined) return true
      if (typeof token !== "string" || !token.trim() || seen.has(token)) return false
      seen.add(token)
    }
  } catch {
    return false
  }
}

// ---- waiters ---------------------------------------------------------------------------------------------------------

// A JMESPath expression of a Smithy waiter, as far as AWS's waiters use them: fields, [] and [*] projections, an
// index, and length().
function jmes(value, expression) {
  const length = /^length\((.*)\)$/.exec(expression)
  if (length !== null) {
    const inner = jmes(value, length[1])
    return Array.isArray(inner) || typeof inner === "string" ? inner.length : null
  }
  let current = [value]
  let projected = false
  for (const step of expression.match(/[^.[\]]+|\[[^\]]*\]/g) ?? []) {
    if (step === "[]" || step === "[*]") {
      current = current.flatMap((item) => (Array.isArray(item) ? item : []))
      projected = true
    } else if (/^\[\d+\]$/.test(step)) current = current.map((item) => (Array.isArray(item) ? item[Number(step.slice(1, -1))] : undefined))
    else if (step.startsWith("[")) return undefined
    else current = current.map((item) => (item === null || item === undefined ? undefined : item[step]))
    current = current.filter((item) => item !== undefined && item !== null)
  }
  return projected ? current : current[0]
}

function matches(acceptor, outcome) {
  const matcher = acceptor.matcher
  if (matcher.success !== undefined) return outcome.error === undefined ? matcher.success === true : matcher.success === false
  // An error that says the resource isn't there is the one a waiter's "NotFound" acceptor waits for, whatever its
  // code: a service answers one of its own codes for a resource that went (ResourceNotFoundException beside
  // InvalidVpcPeeringConnectionID.NotFound).
  if (matcher.errorType !== undefined) return outcome.error !== undefined && (outcome.error.awsCode === matcher.errorType || (/NotFound|NoSuch/.test(matcher.errorType) && outcome.error.tag === "aws.NotFound"))
  const spec = matcher.output ?? matcher.inputOutput
  if (spec === undefined || outcome.error !== undefined) return false
  const found = jmes(matcher.output !== undefined ? outcome.output : { input: outcome.input, output: outcome.output }, spec.path)
  switch (spec.comparator) {
    case "stringEquals":
      return found === spec.expected
    case "booleanEquals":
      return String(found) === String(spec.expected)
    case "allStringEquals":
      return Array.isArray(found) && found.length > 0 && found.every((item) => item === spec.expected)
    case "anyStringEquals":
      return Array.isArray(found) && found.some((item) => item === spec.expected)
    default:
      return false
  }
}

async function wait(api, driver, waiter, ctx, gone = false) {
  if (waiter === undefined) return
  const until = Date.now() + (waiter.timeoutMs ?? 15 * 60_000)
  const input = inputOf(waiter, ctx, driver)
  for (let attempt = 0; ; attempt++) {
    let outcome
    try {
      outcome = { input, output: await call(api, driver, waiter, input) }
    } catch (error) {
      if (error.tag === undefined) throw error
      outcome = { input, error }
    }
    const acceptor = waiter.acceptors.find((each) => matches(each, outcome))
    if (acceptor?.state === "success") return
    if (acceptor?.state === "failure") throw typed("aws.Failed", "waiting on " + waiter.op + " found the resource failed" + (outcome.error ? ": " + outcome.error.message : ""))
    // A delete's waiter that finds nothing at all: what it waits for is gone.
    if (acceptor === undefined && outcome.error !== undefined && gone && isMissing(driver, outcome.error)) return
    if (acceptor === undefined && outcome.error !== undefined) throw outcome.error
    if (Date.now() > until) throw typed("aws.Unavailable", "waiting on " + waiter.op + " took longer than " + Math.round((waiter.timeoutMs ?? 900_000) / 1000) + " s", { transient: true })
    const delay = Math.min(waiter.maxDelay, waiter.minDelay * 2 ** Math.min(attempt, 6))
    await time.sleep(delay * 1000)
  }
}

// ---- reading ---------------------------------------------------------------------------------------------------------

// What a section of reads says of the resource: { props, outputs } in the program's spelling, or null when the read
// found nothing.
async function readSection(api, driver, section, ctx) {
  let answer
  try {
    answer = await call(api, driver, section, inputOf(section, ctx, driver))
  } catch (error) {
    if (await confirmedMissing(api, driver, section, ctx, error)) return null
    throw error
  }
  let at = answer
  if (section.at !== undefined) {
    const [path, codec] = split(section.at)
    at = decode(walk(answer, path, ctx), codec)
  }
  if (section.pick !== undefined && at !== undefined && at !== null) at = walk(at, section.pick, ctx)
  // Nothing where the resource would be, or an empty value there (a queue's Policy attribute, once deleted; Cognito's
  // DomainDescription of a domain that isn't there, {}, where the read says so), or a resource whose status says it is
  // gone (DELETED, INACTIVE) though AWS still shows it.
  if (at === undefined || at === null || at === "") return null
  // (an empty structure, where the read says that is how its service answers for none: "empty": "missing")
  if (section.empty === "missing" && typeof at === "object" && !Array.isArray(at) && Object.keys(at).length === 0) return null
  if (section === driver.read && goneBy(driver, answer, ctx)) return null
  const props = {}
  for (const [prop, spec] of Object.entries(section.props ?? {})) {
    if (typeof spec === "object" && spec.fields !== undefined) {
      // A record made of fields from here and there: { fields: { enabled: "Status:enabled", name: "Name" } }.
      const out = {}
      for (const [field, path] of Object.entries(spec.fields)) {
        const [inner, codec] = split(path)
        const value = decode(walk(at, inner, ctx), codec)
        if (value !== undefined) out[field] = value
      }
      if (Object.keys(out).length > 0) props[prop] = out
      continue
    }
    if (typeof spec === "object" && spec.items === undefined) {
      // A field that means what the program sent only where the answer says so: { path: "Value", unless: { Type:
      // "SecureString" } } (a secure string's value comes back encrypted).
      if (Object.entries(spec.unless ?? {}).some(([field, value]) => walk(at, field, ctx) === value)) continue
      const [path, codec] = split(spec.path)
      const value = decode(walk(at, path, ctx), codec)
      if (value !== undefined) props[prop] = fromWire(value, driver.props?.[prop]?.tree, decode)
      continue
    }
    if (typeof spec === "object") {
      // A list of records, each respelled back: { path: "AttributeDefinitions", items: { name: "AttributeName" } }.
      const list = walk(at, spec.path, ctx)
      if (!Array.isArray(list)) continue
      const items = list.map((item) => {
        const out = {}
        for (const [field, member] of Object.entries(spec.items)) {
          const [path, codec] = split(member)
          const value = decode(walk(item, path, ctx), codec)
          if (value !== undefined) out[field] = value
        }
        return out
      })
      props[prop] = spec.first === true ? items[0] : items
      continue
    }
    const [path, codec] = split(spec)
    const value = decode(path.startsWith("~") || path.startsWith("$") ? resolveText(path, ctx) : walk(at, path, ctx), codec)
    if (value !== undefined) props[prop] = fromWire(value, driver.props?.[prop]?.tree, decode)
  }
  const outputs = {}
  for (const [output, spec] of Object.entries(section.outputs ?? {})) {
    const [path, codec] = split(spec)
    const value = decode(path.startsWith("~") || path.startsWith("$") ? resolveText(path, ctx) : walk(at, path, ctx), codec)
    if (value !== undefined) outputs[output] = value
  }
  return { props, outputs, answer }
}

async function readLive(api, driver, ctx) {
  const until = Date.now() + (driver.consistency ?? 0)
  for (let pause = 500; ; pause = Math.min(pause * 2, 4000)) {
    const main = await readSection(api, driver, driver.read, ctx)
    if (main !== null) {
      ctx.out = main.answer
      for (const extra of driver.reads ?? []) {
        // A read that only says what a prop the program declares is: an object's content.
        if (extra.when !== undefined && ctx.props[extra.when] === undefined) continue
        const more = await readSection(api, driver, extra, ctx)
        if (more === null) continue
        Object.assign(main.props, more.props)
        Object.assign(main.outputs, more.outputs)
      }
      if (driver.tags?.list !== undefined) {
        const tags = await readSection(api, driver, driver.tags.list, ctx)
        if (tags !== null && tags.props.tags !== undefined) main.props.tags = tags.props.tags
      }
      // The tag that marks what thermite made is its own, never a prop's.
      if (driver.mark !== undefined && main.props.tags !== undefined) {
        const { [driver.mark]: _mark, ...rest } = main.props.tags
        main.props.tags = rest
      }
      return main
    }
    if (Date.now() + pause > until) return null
    await time.sleep(pause)
  }
}

function outputsOf(def, live, ctx) {
  const outputs = {}
  for (const output of Object.keys(def.outputs)) {
    const value = live.outputs[output]
    outputs[output] = value === undefined ? null : value
  }
  return outputs
}

// ---- the context of a call -------------------------------------------------------------------------------------------

function contextOf(input, physical, api) {
  const driver = input.def.driver
  const props = input.props ?? input.row?.inputs ?? {}
  const id = physical === undefined || physical === null ? [] : String(physical).split(SEPARATOR)
  let name = driver.name === null ? undefined : props[driver.name]
  // The name thermite chose: the physical ID where the ID is the name, else what the resource answered it was. A
  // resource whose ID AWS chose (an API's) is never named after its ID.
  if (name === undefined && driver.name !== null) {
    const named = driver.id.includes("$name")
    // A create's (a replace's too) is the name the engine planned for it, never the old resource's.
    if (input.named !== undefined) name = input.named
    else if (input.op === "create") name = input.physical
    // (the part of the physical ID the name is, where the ID has more than it: a budget's is its account and its name)
    else name = input.prior?.outputs?.[driver.name] ?? input.row?.outputs?.[driver.name] ?? (named ? String(input.physical).split(SEPARATOR)[driver.id.indexOf("$name")] : undefined) ?? undefined
  }
  const ctx = { props, id, name, physical: input.physical, nonce: input.nonce ?? undefined, out: {}, region: api?.region, account: api?.account }
  // A physical ID that isn't the resource's own (the name thermite chose before a create that didn't finish) is
  // made again from the props, where they say it.
  if (id.length > 0 && id.length !== driver.id.length) {
    const again = driver.id.every((expression) => typeof expression !== "string" || !expression.startsWith("$out")) ? idOf(driver, { ...ctx, name: name ?? physical }) : null
    if (again !== null) ctx.id = again
  }
  return ctx
}

// The files a type sends: a prop that is an asset (thermite.asset) is read here, a folder zipped, as the operation
// that takes it wants its bytes.
async function filesOf(driver, props) {
  const files = {}
  for (const [prop, wire] of Object.entries(driver.props)) {
    if (wire.asset === undefined || props[prop] === undefined || props[prop]?.$asset === undefined) continue
    const root = String(props[prop].$asset).replace(/\/+$/, "")
    const found = await fs.stat(root)
    if (found === null) throw typed("aws.InvalidRequest", "the asset " + root + " of " + prop + " is not there")
    if (found.type === "file" && (wire.asset !== "zip" || root.endsWith(".zip"))) {
      files[prop] = await fs.read(root)
      continue
    }
    const entries = []
    const walkFolder = async (folder, prefix) => {
      for (const entry of await fs.list(folder)) {
        if (entry.type === "directory") await walkFolder(folder + "/" + entry.name, prefix + entry.name + "/")
        else entries.push({ name: prefix + entry.name, data: await fs.read(folder + "/" + entry.name), mode: 0o644 })
      }
    }
    if (found.type === "file") entries.push({ name: root.slice(root.lastIndexOf("/") + 1), data: await fs.read(root), mode: 0o644 })
    else await walkFolder(root, "")
    files[prop] = await zip.create(entries)
  }
  return files
}

function idOf(driver, ctx) {
  const parts = driver.id.map((expression) => evaluate(expression, ctx, driver))
  if (parts.some((part) => part === undefined || part === null || part === "")) return null
  return parts.map(String)
}

// ---- changes ---------------------------------------------------------------------------------------------------------

const declared = (value) => value !== undefined

// The calls of an "after" or an "update" entry: one, or one per key of "each" that is declared.
async function runEntry(api, driver, entry, ctx, changed) {
  await runCalls(api, driver, entry, ctx, changed)
  if (entry.waitFor !== undefined) await wait(api, driver, driver.waiters?.[entry.waitFor], ctx)
}

async function runCalls(api, driver, entry, ctx, changed) {
  if (entry.each !== undefined) {
    for (const [prop, key] of Object.entries(entry.each)) {
      if (changed !== undefined && !changed.includes(prop)) continue
      const value = evaluate(prop, ctx, driver)
      if (value === undefined && changed === undefined) continue
      await changing(api, driver, entry, inputOf(entry, { ...ctx, key, value: value ?? "" }, driver))
    }
    return
  }
  await changing(api, driver, entry, inputOf(entry, ctx, driver))
}

// A change AWS answers has nothing in it to change (ElastiCache's "No modifications were requested", CloudFormation's
// "No updates are to be performed"): what it would put is there already, as when a create takes over what a crash
// left and sends what it can't read back.
const UNCHANGED = /No modifications were requested|No updates are to be performed/i

async function changing(api, driver, entry, input) {
  try {
    return await retried(api, driver, entry, input)
  } catch (error) {
    if (error.tag !== undefined && UNCHANGED.test(String(error.message))) return {}
    throw error
  }
}

// A call sent again for as long as its section's "retry" says AWS needs to catch up: a role IAM made a moment ago
// that Lambda can't assume yet, a queue's name SQS keeps for a minute after its delete, a table DynamoDB is still
// tagging.
async function retried(api, driver, section, input) {
  const retry = section.retry ?? []
  const until = Date.now() + Math.max(0, ...retry.map((each) => each.timeoutMs ?? 30_000))
  // Populate idempotency tokens once so every retry transmits the identical request token.
  const body = tokened(driver, section.op, input)
  for (let pause = 1000; ; pause = Math.min(pause * 2, 5000)) {
    try {
      return await call(api, driver, section, body)
    } catch (error) {
      const again = retry.some((each) => error.awsCode === each.code && (each.message === undefined || String(error.message).includes(each.message)))
      if (!again || Date.now() + pause > until) throw error
      await time.sleep(pause)
    }
  }
}

const createCall = (api, driver, ctx) => retried(api, driver, driver.create, inputOf(driver.create, ctx, driver))

// A resource AWS makes or changes in the background, where no waiter of the model waits for it: its status (the data's
// "settle") is read until it is no longer busy (CREATING, PENDING, IN_PROGRESS).
// The status the data's "settle" reads, and whether it is one of the resource's being gone.
function statusOf(driver, answer, ctx) {
  const [path, codec] = split(driver.settle.path)
  return decode(walk(answer, path, ctx), codec)
}

function goneBy(driver, answer, ctx) {
  if (driver.settle?.gone === undefined) return false
  const status = statusOf(driver, answer, ctx)
  return driver.settle.gone.some((value) => same(status, typeof value === "string" && value.startsWith("~") ? parsedIfJson(resolveText(value, ctx)) : value))
}

async function settle(api, driver, ctx) {
  const spec = driver.settle
  if (spec?.busy === undefined) return
  const until = Date.now() + 15 * 60_000
  for (let pause = 1000; ; pause = Math.min(pause * 2, 10_000)) {
    let answer
    try {
      answer = await call(api, driver, driver.read, inputOf(driver.read, ctx, driver))
    } catch (error) {
      if (await confirmedMissing(api, driver, driver.read, ctx, error)) return
      throw error
    }
    if (!spec.busy.includes(statusOf(driver, answer, ctx))) return
    if (Date.now() + pause > until) throw typed("aws.NotStabilized", "waiting on " + driver.read.op + " found it still " + statusOf(driver, answer, ctx), { transient: true })
    await time.sleep(pause)
  }
}

// Tags a service puts in the background (DynamoDB's): the change waits until a read shows them, or the next read
// would find them changed.
async function settled(api, driver, ctx, wanted) {
  if (driver.tags?.settle !== true || driver.tags.list === undefined) return
  const until = Date.now() + 60_000
  for (let pause = 500; ; pause = Math.min(pause * 2, 4000)) {
    const live = await readLive(api, driver, { ...ctx })
    if (same(live?.props.tags ?? {}, wanted ?? {}) || Date.now() + pause > until) return
    await time.sleep(pause)
  }
}

// The ID of what an interrupted create made, found by its name: an operation that looks it up (GetQueueUrl), or an
// ID made of it (an IAM policy's ARN), which a read then has to find.
async function recovered(api, driver, ctx) {
  // AWS shows what it just made a while after: a lookup that finds nothing is made again, for three minutes in the
  // Resource Groups Tagging API (which shows a tag late), two in EC2's and half a minute in another service's own,
  // before nothing is what a crash left.
  // (EC2's describe calls find a tag a while after too: two minutes there)
  const until = Date.now() + (driver.recover.service !== undefined ? 180_000 : driver.service.p === "ec2Query" ? 120_000 : 30_000)
  for (let pause = 2000; ; pause = Math.min(pause * 2, 10_000)) {
    const found = await recoveredOnce(api, driver, ctx)
    if (found !== null || Date.now() + pause > until) return found
    await time.sleep(pause)
  }
}

async function recoveredOnce(api, driver, ctx) {
  const look = { ...ctx, out: {} }
  if (driver.recover.op !== undefined) {
    try {
      // A lookup in another service, the Resource Groups Tagging API's, which finds a resource by its tag.
      look.out = driver.recover.service !== undefined
        ? await invoke(api, driver.recover.service, driver.recover.ops[driver.recover.op], driver.recover.shapes, inputOf(driver.recover, ctx, driver))
        : await call(api, driver, driver.recover, inputOf(driver.recover, ctx, driver))
    } catch (error) {
      if (isMissing(driver, error, driver.recover.missing)) return null
      throw error
    }
  }
  // Each one the lookup lists, in turn: it lists what a run before made by the same name too, deleted or failed (a NAT
  // gateway's stays a while), and the one this create made is the first that is still there and that the create's
  // waiter wouldn't call failed.
  const listed = (expression) => typeof expression === "string" && expression.includes("[0]")
  const lists = driver.recover.id.filter(listed).map((expression) => evaluate(expression.slice(0, expression.indexOf("[0]")), look, driver))
  const count = Math.min(10, Math.max(1, ...lists.map((list) => (Array.isArray(list) ? list.length : 1))))
  for (let at = 0; at < count; at++) {
    const id = driver.recover.id.map((expression) => {
      const nth = listed(expression) ? expression.replace("[0]", "[" + at + "]") : expression
      return typeof nth === "string" && nth.startsWith("~") ? resolveText(nth, look) : evaluate(nth, look, driver)
    })
    if (id.some((part) => part === undefined || part === null || part === "")) continue
    const found = { ...ctx, id: id.map(String) }
    if ((await readSection(api, driver, driver.read, found)) === null || (await failed(api, driver, found))) continue
    return found.id
  }
  return null
}

// Whether the create's waiter would call what is there failed (a NAT gateway's State failed).
async function failed(api, driver, ctx) {
  const waiter = driver.waiters?.create
  if (waiter === undefined) return false
  const input = inputOf(waiter, ctx, driver)
  let outcome
  try {
    outcome = { input, output: await call(api, driver, waiter, input) }
  } catch (error) {
    if (error.tag === undefined) throw error
    outcome = { input, error }
  }
  return waiter.acceptors.find((each) => matches(each, outcome))?.state === "failure"
}

const owned = (what, physical) =>
  coded("E_OWNED", what + " already exists, and this stack didn't make it", "adopt it with the option adopt: \"" + physical + "\", or give it another name")

async function create(api, input) {
  const def = input.def
  const driver = def.driver
  const ctx = contextOf(input, undefined, api)
  ctx.files = await filesOf(driver, ctx.props)
  // A resource whose ID is known before it is made is looked for first: one an interrupted run made is taken over,
  // and one this stack didn't make is left alone.
  const before = driver.id.every((expression) => typeof expression !== "string" || !expression.startsWith("$out")) ? idOf(driver, ctx) : null
  // A configuration its parent always has (a bucket's ownership controls, its versioning) is taken over: its create
  // puts it whatever is there.
  if (before !== null && driver.adopts !== true) {
    const live = await readSection(api, driver, driver.read, { ...ctx, id: before })
    if (live !== null) {
      if (!input.recovering) throw owned(input.type + " " + before.join(SEPARATOR), before.join(SEPARATOR))
      return update(api, { ...input, op: "update", named: ctx.name, physical: before.join(SEPARATOR), prior: null })
    }
  }
  // A create a crash interrupted, of a resource whose ID AWS chooses: the data says how to find it by its name. One
  // that sends its nonce as a client token (D45) is its own lookup: sent again, it answers what the first one made.
  // (unless the recover looks for the nonce itself: Route 53 answers a CallerReference it saw with an error)
  const byToken = ctx.nonce !== undefined && JSON.stringify(driver.create.in ?? {}).includes('"$nonce"') && !JSON.stringify(driver.recover ?? {}).includes("$nonce")
  if (input.recovering && driver.recover !== undefined && !byToken) {
    const found = await recovered(api, driver, ctx)
    if (found !== null) return update(api, { ...input, op: "update", named: ctx.name, physical: found.join(SEPARATOR), prior: null })
  }
  // A resource AWS names itself is tagged with the name thermite chose (driver.mark) as it is made, in the same
  // call: what a create that never answered made is found by it.
  const marked = driver.mark === undefined ? ctx : { ...ctx, props: { ...ctx.props, tags: { ...(ctx.props.tags ?? {}), [driver.mark]: ctx.physical } } }
  ctx.out = await createCall(api, driver, marked)
  const id = idOf(driver, ctx)
  if (id === null) throw new Error(input.type + ": the answer of " + driver.create.op + " has no ID: the factory's mapping of it is missing one (factory/aws/patches)")
  ctx.id = id
  await wait(api, driver, driver.waiters?.create, ctx)
  await settle(api, driver, ctx)
  for (const entry of driver.after ?? []) {
    if ((entry.props ?? []).some((prop) => declared(ctx.props[prop]))) await runEntry(api, driver, entry, ctx)
  }
  if (driver.tags?.tag !== undefined && driver.tags.onCreate === false && ctx.props.tags !== undefined && Object.keys(ctx.props.tags).length > 0) {
    await retried(api, driver, driver.tags.tag, inputOf(driver.tags.tag, { ...ctx, tags: ctx.props.tags }, driver))
  }
  if (ctx.props.tags !== undefined) await settled(api, driver, ctx, ctx.props.tags)
  const live = await readLive(api, driver, ctx)
  return { physical: id.join(SEPARATOR), outputs: live === null ? {} : outputsOf(def, live, ctx) }
}

// Whether a prop of the program differs from what is live. One AWS never shows is compared with what the program
// declared before.
function differs(driver, prop, ctx, live, prior) {
  const wanted = ctx.props[prop]
  if (driver.props[prop]?.writeOnly === true || live.props[prop] === undefined && wanted !== undefined && !(prop in live.props) && prior !== null) {
    return !same(parsedIfJson(wanted), parsedIfJson(prior?.inputs?.[prop]))
  }
  if (wanted === undefined) return prior?.inputs?.[prop] !== undefined
  return !same(parsedIfJson(wanted), parsedIfJson(like(wanted, ordered(driver, prop, wanted, live.props[prop]))))
}

// A list AWS keeps in an order of its own (a listener rule's conditions, data "unordered"): its items in the
// program's order, where they are the program's.
function ordered(driver, prop, declared, live) {
  if (driver.props[prop]?.unordered !== true || !Array.isArray(declared) || !Array.isArray(live)) return live
  const rest = [...live]
  const out = []
  for (const item of declared) {
    const at = rest.findIndex((each) => same(parsedIfJson(item), parsedIfJson(like(item, each))))
    if (at >= 0) out.push(rest.splice(at, 1)[0])
  }
  return [...out, ...rest]
}

async function update(api, input) {
  const def = input.def
  const driver = def.driver
  const ctx = contextOf(input, input.physical, api)
  ctx.files = await filesOf(driver, ctx.props)
  const prior = input.prior ?? null
  const live = await readLive(api, driver, ctx)
  if (live === null) throw coded("E_RESOURCE_GONE", "the " + input.type + " " + input.physical + " that this update expects no longer exists")
  ctx.out = live.answer
  const sent = []
  for (const entry of driver.update ?? []) {
    const changed = (entry.props ?? []).filter((prop) => differs(driver, prop, ctx, live, prior))
    if (changed.length === 0) continue
    sent.push(...changed)
    // A prop the program stopped declaring is taken off where the data says how.
    if (entry.unset !== undefined && changed.every((prop) => ctx.props[prop] === undefined)) {
      await call(api, driver, entry.unset, inputOf(entry.unset, ctx, driver))
      continue
    }
    await runEntry(api, driver, entry, ctx, entry.each === undefined ? undefined : changed)
  }
  if (driver.tags !== undefined && differs(driver, "tags", ctx, live, prior)) {
    const wanted = ctx.props.tags ?? {}
    const current = live.props.tags ?? prior?.inputs?.tags ?? {}
    const untag = Object.keys(current).filter((key) => wanted[key] === undefined)
    if (untag.length > 0 && driver.tags.untag !== undefined) await retried(api, driver, driver.tags.untag, inputOf(driver.tags.untag, { ...ctx, untag }, driver))
    const put = Object.fromEntries(Object.entries(wanted).filter(([key, value]) => current[key] !== value))
    if (Object.keys(put).length > 0 && driver.tags.tag !== undefined) await retried(api, driver, driver.tags.tag, inputOf(driver.tags.tag, { ...ctx, tags: driver.tags.whole === true ? wanted : put }, driver))
    await settled(api, driver, ctx, wanted)
  }
  await wait(api, driver, driver.waiters?.update, ctx)
  await settle(api, driver, ctx)
  let after = (await readLive(api, driver, ctx)) ?? live
  // Some services show a change a while after they take it, and one copy of it before another (an S3 bucket's
  // lifecycle rules, an SSM maintenance window): for as long as the data's "consistency" says, it is read again until
  // every read has shown what was sent for a quarter of that (15 s at most).
  const shows = (state) => sent.every((prop) => driver.props[prop]?.writeOnly === true || state.props[prop] === undefined || !differs(driver, prop, ctx, state, prior))
  const until = Date.now() + (driver.consistency ?? 0)
  const stable = Math.min(15_000, (driver.consistency ?? 0) / 4)
  let since = shows(after) ? Date.now() : null
  for (let pause = 500; sent.length > 0 && Date.now() + pause <= until && (since === null || Date.now() - since < stable); pause = Math.min(pause * 2, 2000)) {
    await time.sleep(pause)
    after = (await readLive(api, driver, ctx)) ?? after
    if (!shows(after)) since = null
    else since ??= Date.now()
  }
  return { physical: input.physical, outputs: outputsOf(def, after, ctx) }
}

async function apply(api, input) {
  if (input.op === "update") return update(api, input)
  return create(api, input)
}

// What is live, in the shape of the type's props and outputs, or null when it is gone.
async function read(api, input) {
  const def = input.def
  const driver = def.driver
  const ctx = contextOf(input, input.physical, api)
  const live = await readLive(api, driver, ctx)
  if (live === null) return null
  const known = declaredBy(input)
  const names = Object.keys(known).length > 0 ? Object.keys(known) : Object.keys(def.props)
  const props = {}
  for (const prop of names) {
    if (def.props[prop] === undefined) continue
    // A handle the program declared stays one: what is live is compared with its bytes nowhere in the VM.
    if (driver.props[prop]?.writeOnly === true || (!(prop in live.props) && known[prop] !== undefined) || marker(known[prop])) {
      if (known[prop] !== undefined) props[prop] = known[prop]
      continue
    }
    let value = ordered(driver, prop, known[prop], live.props[prop])
    if (value === undefined && known[prop] === undefined) continue
    if (known[prop] !== undefined && !marker(known[prop])) {
      const shaped = like(known[prop], value)
      value = same(parsedIfJson(known[prop]), parsedIfJson(shaped)) ? known[prop] : shaped
    }
    props[prop] = value === undefined ? null : value
  }
  return { physical: input.physical, props, outputs: outputsOf(def, live, ctx) }
}

// What has to go before a delete, or after it: { op, in, forEach, where, then } calls "then" for each item of the
// answer at "forEach" whose fields are "where"'s, and only where the prop "when" names is true (a user's
// forceDestroy). False when the resource is gone.
async function sweep(api, driver, entries, ctx) {
  for (const entry of entries ?? []) {
    if (entry.when !== undefined && ctx.props[entry.when] !== true) continue
    let answer
    try {
      answer = await call(api, driver, entry, inputOf(entry, ctx, driver))
    } catch (error) {
      if ((entry.missing ?? []).includes(error.awsCode)) continue
      if (isMissing(driver, error)) return false
      throw error
    }
    if (entry.forEach === undefined) continue
    for (const item of walk(answer, entry.forEach, ctx) ?? []) {
      const wanted = (value) => (typeof value === "string" && value.startsWith("$") ? evaluate(value, ctx, driver) : value)
      if (entry.where !== undefined && Object.entries(entry.where).some(([field, value]) => item?.[field] !== wanted(value))) continue
      try {
        await call(api, driver, entry.then, inputOf(entry.then, { ...ctx, item }, driver))
      } catch (error) {
        if (!isMissing(driver, error)) throw error
      }
    }
  }
  return true
}

async function destroy(api, input) {
  const driver = input.def.driver
  const ctx = contextOf(input, input.physical, api)
  // A create the engine never heard back from leaves the name it chose as the physical ID. Where AWS chooses the
  // ID, that name is none: the data's "recover" finds what the create made by it, or nothing can.
  if (input.row !== undefined && input.row.outputs === null && driver.id.some((expression) => typeof expression === "string" && expression.startsWith("$out"))) {
    const found = driver.recover === undefined ? null : await recovered(api, driver, ctx)
    if (found === null) return
    ctx.id = found
  }
  if (!(await sweep(api, driver, driver.delete.before, ctx))) return
  // A delete that names the version it deletes (CloudFront's IfMatch, the ETag a read answers) reads it first.
  if (driver.delete.fresh === true) {
    const live = await readSection(api, driver, driver.read, ctx)
    if (live === null) return
    ctx.out = live.answer
  }
  try {
    await retried(api, driver, driver.delete, inputOf(driver.delete, ctx, driver))
  } catch (error) {
    if (!(await confirmedMissing(api, driver, driver.delete, ctx, error))) throw error
  }
  await sweep(api, driver, driver.delete.after, ctx)
  await wait(api, driver, driver.waiters?.delete, ctx, true)
}

export const generic = { apply, read, destroy }

// What reads.js shares: an operation's input from expressions, and a path into an answer with its codec.
export const requestOf = (section, ctx, driver) => inputOf(section, ctx, driver)

export function walkPath(value, spec, ctx) {
  const [path, codec] = split(spec)
  if (path.startsWith("$") || path.startsWith("~")) return resolveText(path, ctx)
  return decode(walk(value, path, ctx), codec)
}
export { plain }
