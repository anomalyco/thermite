// What the driver and the reads may look into of a value. Pure.

export const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

// What stands where a value can't be looked into: one that isn't known yet, a secret handle. Each is an object with a
// key that starts with "$".
export const marker = (value) => plain(value) && Object.keys(value).some((key) => key.startsWith("$"))

// What is live, cut down to what a declaration names. A field the program doesn't declare isn't managed, at any
// depth, so a default the API adds beside the declared fields is not a difference. A declared field that is gone is
// null. A list is compared item by item, and an item the program doesn't have is a difference as it is.
export function like(declared, live) {
  if (Array.isArray(declared) && Array.isArray(live)) return live.map((item, at) => (at < declared.length ? like(declared[at], item) : item))
  if (!plain(declared) || marker(declared) || !plain(live)) return live
  const out = {}
  for (const key of Object.keys(declared)) out[key] = live[key] === undefined ? null : like(declared[key], live[key])
  return out
}

// What a read has to compare what is live with: the row of a refresh, the declared props of an adoption, or nothing.
export const declaredBy = (input) => (input.row !== undefined ? input.row.inputs : input.props ?? {})

// Whether two values are the same value.
export const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
