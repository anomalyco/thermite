// Shapes: how a field is spelled in a program and on the wire, and what of a value plan() and the driver may look
// into. Pure, so that plan.js can import it.
//
// A program spells AWS's fields in camelCase at every depth (bucketName, versioningConfiguration.status), and
// CloudFormation in PascalCase (BucketName, VersioningConfiguration.Status). A type's data carries the respelling
// as a tree: 0 where nothing is respelled, { o: { prop: [Wire, tree] } } for a record, { l: tree } for the items of
// a list and { m: tree } for the values of a map, whose keys are the program's and never respelled. A node may say
// a codec, "c", that what it respells takes on the wire, where AWS keeps a field inside a prop in another shape: a
// list of records as a map by one of their fields (GuardDuty's criteria), text as a record of one field (Direct
// Connect's route filter prefixes). The codecs are lib/generic.js's, which gives them as "encode" and "decode".

export const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// What stands where a value can't be looked into: one that isn't known yet, a secret handle, an asset. Each is an
// object with a key that starts with "$".
export const marker = (value) => plain(value) && Object.keys(value).some((key) => key.startsWith("$"))

export function toWire(value, tree, encode) {
  if (tree === undefined || tree === 0 || value === null || value === undefined) return value
  const out = respelled(value, tree, encode)
  return tree.c === undefined || marker(out) ? out : encode(out, tree.c)
}

function respelled(value, tree, encode) {
  if (Array.isArray(value)) return tree.l === undefined ? value : value.map((item) => toWire(item, tree.l, encode))
  if (!plain(value) || marker(value)) return value
  const out = {}
  for (const key of Object.keys(value)) {
    if (tree.m !== undefined) out[key] = toWire(value[key], tree.m, encode)
    else if (tree.o !== undefined && tree.o[key] !== undefined) out[tree.o[key][0]] = toWire(value[key], tree.o[key][1], encode)
    else out[key] = value[key]
  }
  return out
}

export function fromWire(given, tree, decode) {
  if (tree === undefined || tree === 0 || given === null || given === undefined) return given
  const value = tree.c === undefined ? given : decode(given, tree.c)
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) return tree.l === undefined ? value : value.map((item) => fromWire(item, tree.l, decode))
  if (!plain(value)) return value
  const back = {}
  for (const [key, [wire, inner]] of Object.entries(tree.o ?? {})) back[wire] = [key, inner]
  const out = {}
  for (const key of Object.keys(value)) {
    if (tree.m !== undefined) out[key] = fromWire(value[key], tree.m, decode)
    else if (back[key] !== undefined) out[back[key][0]] = fromWire(value[key], back[key][1], decode)
    else out[key] = value[key]
  }
  return out
}

// What is live, cut down to what a declaration names. A field the program doesn't declare isn't managed, at any
// depth, so a default AWS adds beside the declared fields is not a difference. A declared field that is gone is
// null. A list is compared item by item; an item the program doesn't have is a difference as it is.
export function like(declared, live) {
  if (Array.isArray(declared) && Array.isArray(live)) return live.map((item, at) => (at < declared.length ? like(declared[at], item) : item))
  if (!plain(declared) || marker(declared) || !plain(live)) return live
  const out = {}
  for (const key of Object.keys(declared)) out[key] = live[key] === undefined ? null : like(declared[key], live[key])
  return out
}

const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical)
  if (!plain(value)) return value
  const out = {}
  for (const key of Object.keys(value).sort()) out[key] = canonical(value[key])
  return out
}

export const text = (value) => JSON.stringify(canonical(value ?? null))

// Whether two values are the same: records whatever the order of their keys, lists in order, numbers and the text
// of them alike (CloudFormation answers "30" for 30 in places), and, when "unordered", lists whatever the order of
// their items.
export function same(a, b, unordered = false) {
  if (a === undefined) a = null
  if (b === undefined) b = null
  if (typeof a === "number" && typeof b === "string") return String(a) === b
  if (typeof a === "string" && typeof b === "number") return a === String(b)
  if (typeof a === "boolean" && typeof b === "string") return String(a) === b
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    if (unordered) {
      const left = a.map(text).sort()
      const right = b.map(text).sort()
      return left.every((item, at) => item === right[at])
    }
    return a.every((item, at) => same(item, b[at]))
  }
  if (plain(a) && plain(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const key of keys) if (!same(a[key], b[key])) return false
    return true
  }
  return text(a) === text(b)
}

// A JSON document AWS gives back as text, where the program wrote an object (a policy document), or the other way.
export function parsedIfJson(value) {
  if (typeof value !== "string") return value
  const trimmed = value.trim()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return value
  try {
    return JSON.parse(trimmed)
  } catch {
    return value
  }
}

// What a read has to compare what is live with: the row of a refresh, the declared props of an adoption, or
// nothing.
export const declaredBy = (input) => (input.row !== undefined ? input.row.inputs : input.props ?? {})

export const equal = (a, b) => text(a) === text(b)
