// The thermite prelude: what a program sees of the host.
//
// This file is the module "thermite:prelude". It runs at the start of every pass and returns the two globals a
// program gets: "thermite", and "__t", the helpers program files call (imports, and what the types and reads of a
// plugin instance call). What the host hands over carries labels (crate::labels): a value that is known after apply,
// a known output and a secret handle. The VM keeps them on whatever the program computes and asks the host when one
// would decide control flow. A decision made in this file is the engine's own, and goes as the values say.

function at() {
  return new Error("at").stack
}

// ---- records ------------------------------------------------------------------
//
// Reading a name a record doesn't have is an error, where plain JavaScript hands back undefined: an output a type
// doesn't declare (D30), an output another stack doesn't return (D25). A record is a host-items object: a name that
// neither it nor Object.prototype has goes to its own function, which psychoscript calls from the read's own place.
// The host raises the error there, whether anything uses what the read would have given or not.

// The names built-ins look for on any object: JSON.stringify's and a promise's.
const LOOKED_FOR = ["toJSON", "then"]

function missing(what, name) {
  // A name the record declares and holds no value for reads as undefined.
  if (what.names.includes(name) || LOOKED_FOR.includes(name)) return undefined
  // Another is the error, at the read (at() is where the read is).
  return __h_missing(what.kind, what.subject, name, what.names, at())
}

function strict(fields, what) {
  const record = __h_items(Object.prototype, (name) => missing(what, name))
  for (const name of Object.keys(fields)) record[name] = fields[name]
  return Object.freeze(record)
}

// ---- values that are known after apply -------------------------------------
//
// A value that is known after apply is a placeholder of the type its schema declares, labeled with its ref: text, a
// number or a boolean the host makes, or a record, a list or a map made here. A field of a pending record flows, and
// so does an item of a pending list or map at a literal index or key. Anything else asked of a list or a map is a cut.

// What JSON.stringify writes for a pending list or map: the placeholder text the host gave for it.
const texts = new WeakMap()
const CONTAINER = Object.freeze(
  Object.create(null, {
    toJSON: {
      value: function () {
        return texts.get(this)
      },
    },
  }),
)

// The names a conversion to text looks for.
const CONVERSIONS = ["toString", "valueOf", "toLocaleString"]

function isIndex(name) {
  const index = Number(name)
  return Number.isInteger(index) && index >= 0 && String(index) === name
}

function pending(ref, shape, nullable) {
  const placeholder = __h_pending(ref, shape === undefined ? null : shape, nullable)
  if (typeof shape !== "object" || shape === null) return placeholder
  if (shape.object !== undefined) {
    const names = Object.keys(shape.object)
    const fields = {}
    for (const name of names) fields[name] = pending(ref + "." + name, shape.object[name], false)
    const record = strict(fields, { kind: "field", subject: ref, names })
    // A record that may turn out to be null is pending itself: a branch on it is a cut.
    return nullable ? __h_label(record, ref) : record
  }
  const list = shape.list !== undefined
  const what = list ? "a list whose length is known after apply" : "a map whose keys are known after apply"
  const items = __h_items(CONTAINER, (name) => {
    if (CONVERSIONS.includes(name)) return __h_cut(ref, what + " turned into text", at())
    if (!list) return pending(ref + "[" + JSON.stringify(name) + "]", shape.map, false)
    if (isIndex(name)) return pending(ref + "[" + name + "]", shape.list, false)
    return __h_cut(ref, "." + name + " of " + what, at())
  })
  texts.set(items, placeholder)
  return __h_label(Object.freeze(items), ref)
}

// What the host hands over, as program values: a record whose shape a schema declares is strict at every depth, and
// a marker of a pending record, list or map ({ $pending, $t, $n }) is its placeholder. "subject" names a record in
// the error a misspelt name gets.
function wrap(value, shape, subject) {
  if (value === null || typeof value !== "object") return value
  const declared = typeof shape === "object" && shape !== null ? shape : {}
  if (Array.isArray(value)) return value.map((item, index) => wrap(item, declared.list, subject + "[" + index + "]"))
  if (typeof value.$pending === "string") return pending(value.$pending, value.$t, value.$n === true)
  if (typeof value.$asset === "string") return Object.freeze({ $asset: value.$asset, hash: value.hash, path: value.$asset })
  const fields = declared.object
  const out = {}
  for (const key of Object.keys(value)) {
    out[key] = wrap(value[key], fields === undefined ? declared.map : fields[key], subject + "." + key)
  }
  if (fields === undefined) return out
  return strict(out, { kind: "field", subject, names: Object.keys(fields) })
}

// ---- resources and reads ----------------------------------------------------

const records = new WeakMap()

function keyOf(record, option) {
  if (typeof record === "string") return record
  const key = record !== null && typeof record === "object" ? records.get(record) : undefined
  if (key === undefined) {
    return __h_diag(
      "E_OPTION",
      option + " takes the record a resource call returned, or an array of them",
      "pass the value that instance.service.Type(id, props) returned",
      at(),
    )
  }
  return key
}

function options(given) {
  if (given === undefined || given === null) return {}
  const out = {}
  for (const name of Object.keys(given)) {
    const value = given[name]
    if (name === "dependsOn") {
      const list = Array.isArray(value) ? value : [value]
      out.dependsOn = list.map((record) => keyOf(record, "dependsOn"))
    } else {
      out[name] = value
    }
  }
  return out
}

// instance.service.Type(id, props, options): the host's namespace calls this with the instance and the type bound.
function declare(instance, type, id, props, given) {
  const where = at()
  const result = __h_declare(instance, type, id, props === undefined ? {} : props, options(given), where)
  const names = Object.keys(result.record)
  const fields = {}
  for (const name of names) fields[name] = wrap(result.record[name], result.shape[name], result.key + "." + name)
  // Reading an output the type doesn't have is E_NO_SUCH_ATTR, not undefined (D30).
  const record = strict(fields, { kind: "record", subject: result.key, names })
  records.set(record, result.key)
  return record
}

// instance.service.getThing(args) / findThing(args)
function read(instance, name, args) {
  const result = __h_read(instance, name, args === undefined ? {} : args, at())
  // Reading a field the read's result doesn't declare is E_NO_SUCH_ATTR too.
  return wrap(result.value, result.shape, "the result of " + name)
}

// A component a plugin exports: plugin.Name(id, args). The component gets the instance it was called on third, so it
// can declare that plugin's own types without the caller passing the instance back in.
function pluginComponent(instance, name, id, args) {
  const exported = load(__h_plugin_components(instance, name, at()))
  const fn = exported[name]
  if (typeof fn !== "function") {
    return __h_diag("E_UNKNOWN_TYPE", "the plugin exports no component " + name, "use one of the names the plugin exports", at())
  }
  return fn(id, args, __thermite_ns[instance])
}

// ---- thermite.* --------------------------------------------------------------

function plugin(source, config) {
  const result = __h_plugin(source, config === undefined ? null : config, config !== undefined, at())
  return __thermite_ns[result.id]
}

function component(id, fn, given) {
  __h_component_enter(id, given === undefined ? null : given, at())
  try {
    return fn()
  } finally {
    __h_component_exit()
  }
}

function outputs(path, given) {
  const result = __h_outputs(path, given === undefined ? null : given, at())
  const names = Object.keys(result.values)
  // Reading an output the other stack doesn't return is E_OUTPUT_MISSING, not undefined (D25).
  const out = __h_items(Object.prototype, (name) => missing({ kind: "outputs", subject: result.id, names }, name))
  for (const name of names) {
    const value = wrap(result.values[name])
    Object.defineProperty(out, name, {
      enumerable: true,
      get() {
        __h_output_used(result.id, name)
        return value
      },
    })
  }
  return Object.freeze(out)
}

function secret(name) {
  return __h_secret(name, at())
}

function asset(path) {
  return wrap(__h_asset(path, at()))
}

const modules = new Map()

// import ... from "./file.js"
function im(specifier) {
  return load(__h_resolve(specifier, at()))
}

// A module by the path the host resolved: an import's, or a plugin's components.js.
function load(path) {
  if (modules.has(path)) {
    const loaded = modules.get(path)
    if (loaded === undefined) {
      return __h_diag("E_IMPORT_CYCLE", path + " is imported while it is still loading", "break the import cycle", at())
    }
    return loaded
  }
  modules.set(path, undefined)
  const loaded = __h_load(path)
  modules.set(path, loaded)
  return loaded
}

// Names older designs had. Each says what replaced it (api.md, section 2.7).
const GONE = {
  provider: "thermite.plugin(source, config) (D14, D21)",
  providers: "thermite.plugin(source, config) (D14, D21)",
  config: "constants in code and thermite.stage (D12, D20)",
  app: "nothing: project values are in thermite.lock (D15)",
  stackRef: "thermite.outputs(path, { stage }) (D15)",
  approve: "nothing: there are no approvals in code (D7)",
  prompt: "nothing: there are no approvals in code (D7)",
  Action: "a resource type of a plugin, such as command.Command (D6)",
  http: "a resource type of a plugin, such as http.Request (D6)",
  build: "a resource type of a plugin, such as build.Build (D6)",
  Resource: "a plugin folder in the repo (D6)",
  cidr: "plain JS",
  json: "plain JS",
  when: "a plain if",
  either: "a plain if",
  some: "a plain if",
}

const thermite = { plugin, component, outputs, secret, asset, stage: __thermite_stage }
for (const name of Object.keys(GONE)) {
  thermite[name] = () =>
    __h_diag("E_NOT_IN_V3", "thermite." + name + " does not exist", "use " + GONE[name], at())
}
Object.freeze(thermite)

const helpers = Object.freeze({ im, declare, read, pluginComponent })

return { thermite, helpers }
