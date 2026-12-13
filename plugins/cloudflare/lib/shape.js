// Shapes: how a field is spelled in a program and on the wire, and what of a value plan() and the driver may look
// into. Pure, so that plan.js can import it.

export const snake = (name) => name.replace(/[A-Z]/g, (letter) => "_" + letter.toLowerCase())
export const camel = (name) => name.replace(/_+([a-z0-9])/g, (_, letter) => letter.toUpperCase())

export const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// What stands where a value can't be looked into: one that isn't known yet, a secret handle, an asset. Each is an
// object with a key that starts with "$".
export const marker = (value) => plain(value) && Object.keys(value).some((key) => key.startsWith("$"))

// An object's keys respelled, at every depth. Only for objects whose keys are the API's: never for a map the
// program names the keys of.
export function rekey(value, spell) {
  if (Array.isArray(value)) return value.map((item) => rekey(item, spell))
  if (!plain(value) || marker(value)) return value
  const out = {}
  for (const key of Object.keys(value)) out[spell(key)] = rekey(value[key], spell)
  return out
}

// What is live, cut down to what a declaration names. A field the program doesn't declare isn't managed, at any
// depth, so a default the API adds beside the declared fields is not a difference. A declared field that is gone
// is null. A list is compared item by item, and an item the program doesn't have is a difference as it is.
export function like(declared, live) {
  if (Array.isArray(declared) && Array.isArray(live)) return live.map((item, at) => (at < declared.length ? like(declared[at], item) : item))
  if (!plain(declared) || marker(declared) || !plain(live)) return live
  const out = {}
  for (const key of Object.keys(declared)) out[key] = live[key] === undefined ? null : like(declared[key], live[key])
  return out
}

// What a read has to compare what is live with: the row of a refresh, the declared props of an adoption, or
// nothing.
export const declaredBy = (input) => (input.row !== undefined ? input.row.inputs : input.props ?? {})

// Whether two values of a plan are the same value.
export const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
