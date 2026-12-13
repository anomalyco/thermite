// A fake of the API for "thermite plugin test": every resource of the plugin, kept in memory. Written by "thermite
// plugin new", and yours to change: make it answer as the real API does wherever a test should know the difference.
//
// handle() gets one request, { method, path, query, headers, body }, and what the fake holds, and returns
// { status, body, state }. It is pure: what it remembers is the state it hands back.

// The resources, from the plugin's types: where each is made, read and deleted, and the field that names it.
const RESOURCES = __RESOURCES__

// The parameters of a path template in a path, or null when the path is not of that template.
function match(template, path) {
  const pattern = template.split("/")
  const parts = path.split("/")
  if (pattern.length !== parts.length) return null
  const values = {}
  for (let at = 0; at < pattern.length; at++) {
    const parameter = /^\{(.+)\}$/.exec(pattern[at])
    if (parameter !== null) values[parameter[1]] = decodeURIComponent(parts[at])
    else if (pattern[at] !== parts[at]) return null
  }
  return values
}

const missing = (state) => ({ status: 404, body: { message: "there is nothing here" }, state })

// What the API answers with, in the field it wraps its answers in when it does.
const wrapped = (resource, body) => (typeof resource.envelope === "string" ? { [resource.envelope]: body } : body)

export function handle(request, state) {
  const items = state.items ?? {}
  for (const resource of RESOURCES) {
    // Where an item is kept: its type, what it is under, and its own name.
    const under = (where) => resource.name + " " + resource.params.map((name) => where[name]).join("/") + " "
    const item = match(resource.read.path, request.path)
    if (item !== null) {
      const key = under(item) + item[resource.id.param]
      const found = items[key]
      if (request.method === "GET") return found === undefined ? missing(state) : { status: 200, body: wrapped(resource, found), state }
      if (request.method === "DELETE") {
        if (found === undefined) return missing(state)
        const rest = { ...items }
        delete rest[key]
        return { status: 204, state: { ...state, items: rest } }
      }
      if (request.method === "PATCH" || request.method === "PUT") {
        if (found === undefined && !resource.upsert) return missing(state)
        const made = { ...(found ?? { [resource.id.field]: item[resource.id.param] }), ...(request.body ?? {}) }
        return { status: 200, body: wrapped(resource, made), state: { ...state, items: { ...items, [key]: made } } }
      }
    }
    const within = resource.upsert ? null : match(resource.create.path, request.path)
    if (within !== null && request.method === "POST") {
      // The API names what it makes, unless the request names it itself.
      const next = (state.next ?? 0) + 1
      const body = request.body ?? {}
      const name = body[resource.id.field] ?? (resource.id.number ? next : "id-" + next)
      const key = under(within) + name
      if (items[key] !== undefined) return { status: 409, body: { message: name + " already exists" }, state }
      const made = { [resource.id.field]: name, ...body }
      return { status: 201, body: wrapped(resource, made), state: { ...state, next, items: { ...items, [key]: made } } }
    }
    if (within !== null && request.method === "GET") {
      const listed = Object.keys(items).filter((key) => key.startsWith(under(within))).map((key) => items[key])
      return { status: 200, body: wrapped(resource, listed), state }
    }
  }
  return missing(state)
}
