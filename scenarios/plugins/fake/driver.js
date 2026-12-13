// The fake plugin's driver. It talks to the fake cloud over HTTP with fetch, and is driven by the type data: how an
// output is made, what a delete means, how a waiter knows a deployment finished. A real plugin's driver has the
// same entry points (apply, read, destroy, a function per read, the identity check) over the same standard library.

// The fake cloud is one more API: the scenario runner serves it on a local port.
const CLOUD = env.get("FAKE_CLOUD_URL")

// Where an operation's answer holds a secret. Those paths come back as handles, so a secret the cloud makes or
// stores never enters this VM.
const SEALED = {
  "fake:PutResource": ["$.ok.secrets"],
  "fake:GetSecretValue": ["$.ok.fields"],
  "fake:MintToken": ["$.ok.token"],
}

// A failure the type declares: an error with a tag.
function typed(tag, message, options = {}) {
  return Object.assign(new Error(message), { tag, transient: options.transient === true })
}

// What the cloud shows contradicts what the engine believes: an error with one of the engine's codes.
function coded(code, message) {
  return Object.assign(new Error(message), { code })
}

// One operation of the fake API, against the account and region the instance is configured for.
async function call(config, operation, input) {
  if (CLOUD === undefined) throw typed("fake.Unreachable", "FAKE_CLOUD_URL is not set: there is no fake cloud to talk to")
  const response = await fetch(CLOUD + "/call", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // A secret prop is a handle here. It goes out as its bytes when the request leaves the process.
    body: JSON.stringify({ operation, input, target: { account: config.account, region: config.region } }),
    seal: SEALED[operation],
  })
  const answer = await response.json()
  if (answer.crash) {
    // A crash point of a scenario: this process ends here, the way kill -9 ends it.
    await process.exec(["/bin/sh", "-c", "kill -9 $PPID"])
    await time.sleep(600_000)
  }
  if (answer.error) throw typed(answer.error.tag, answer.error.message, { transient: answer.error.transient })
  return answer.ok
}

function merged(input) {
  const defaults = input.defaults ?? {}
  const def = input.def ?? {}
  return {
    outputs: { ...(defaults.outputs ?? {}), ...(def.outputs ?? {}) },
    props: { ...(defaults.props ?? {}), ...(def.props ?? {}) },
    delete: def.delete ?? defaults.delete ?? {},
    driver: { ...(defaults.driver ?? {}), ...(def.driver ?? {}) },
    effect: def.effect ?? defaults.effect ?? false,
  }
}

function spec(output) {
  return typeof output === "string" ? { type: output } : output
}

function fill(template, doc) {
  let out = ""
  let rest = template
  for (;;) {
    const open = rest.indexOf("{")
    if (open < 0) break
    const close = rest.indexOf("}", open)
    if (close < 0) break
    out += rest.slice(0, open)
    const name = rest.slice(open + 1, close)
    let value
    if (name.startsWith("props.")) value = doc.props[name.slice(6)]
    else if (name.startsWith("live.")) value = (doc.live ?? {})[name.slice(5)]
    else if (name === "service") value = doc.type.split(".")[1]
    else if (name === "kind") value = doc.type.split(".").pop().toLowerCase()
    else value = doc[name]
    out += value === undefined || value === null ? "" : String(value)
    rest = rest.slice(close + 1)
  }
  return out + rest
}

function count(rule, doc) {
  if (typeof rule === "number") return rule
  const value = doc.props[rule.prop]
  const base = Array.isArray(value) ? value.length : typeof value === "number" ? value : value ? 1 : 0
  return base + (rule.plus ?? 0)
}

function generate(name, output, doc) {
  const rule = output.driver ?? {}
  const live = doc.live ?? {}
  if (rule.live !== undefined && live[rule.live] !== undefined) return live[rule.live]
  if (rule.when !== undefined && !doc.props[rule.when]) return null
  if (rule.prop !== undefined) return doc.props[rule.prop] ?? rule.default ?? null
  if (rule.value !== undefined) return rule.value
  if (rule.template !== undefined) return fill(rule.template, doc)
  if (rule.version) return doc.version
  if (rule.list !== undefined) {
    const items = []
    const total = count(rule.list.count ?? 1, doc)
    for (let index = 0; index < total; index++) {
      const item = {}
      for (const field of Object.keys(rule.list.item ?? {})) {
        item[field] = fill(rule.list.item[field], { ...doc, index })
      }
      items.push(rule.list.item === undefined ? fill(rule.list.template ?? "{id}-{index}", { ...doc, index }) : item)
    }
    return items
  }
  if (rule.map !== undefined) {
    // A map keyed by the values of some props: one entry per domain of a certificate, say.
    const out = {}
    for (const prop of rule.map.keys) {
      const value = doc.props[prop]
      for (const key of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
        const item = {}
        for (const field of Object.keys(rule.map.item)) item[field] = fill(rule.map.item[field], { ...doc, key })
        out[key] = item
      }
    }
    return out
  }
  if (rule.object !== undefined) {
    const out = {}
    for (const field of Object.keys(rule.object)) out[field] = fill(rule.object[field], doc)
    return out
  }
  if (rule.live !== undefined) return rule.default ?? null
  if (output.echo !== undefined) return doc.props[output.echo] ?? null
  if (name === "id") return doc.id
  if (name === "name") return doc.physical
  if (name === "arn") return fill("arn:fake:{service}:{region}:{account}:{kind}/{physical}", doc)
  if (output.type === "boolean") return true
  if (output.type === "number") return doc.version
  if (output.type === "string") return fill("{kind}-" + name.toLowerCase() + "-{id}", doc)
  return null
}

function outputsOf(def, doc) {
  const out = {}
  for (const name of Object.keys(def.outputs)) {
    const output = spec(def.outputs[name])
    out[name] = output.secret ? (doc.secrets ?? {})[name] ?? null : generate(name, output, doc)
  }
  return out
}

// The props the platform accepted and hasn't applied: the type's data names the live field each one waits in
// (a database's engine version waits for its maintenance window).
function deferredOf(def, doc) {
  const waiting = []
  const rule = def.driver.deferred ?? {}
  for (const prop of Object.keys(rule)) {
    const live = (doc.live ?? {})[rule[prop]]
    if (live !== undefined && doc.props[prop] !== undefined && live !== doc.props[prop]) waiting.push(prop)
  }
  return waiting
}

function secretNames(def) {
  return Object.keys(def.outputs).filter((name) => spec(def.outputs[name]).secret)
}

// A waiter: polls the resource until the field the type names reaches a done state, and turns a terminal state
// into the typed error the type declares for it.
async function waitFor(input, def, doc) {
  const waiter = def.driver.waiter
  if (waiter === undefined) return doc
  let current = doc
  for (let poll = 0; poll < (waiter.polls ?? 20); poll++) {
    const state = (current.live ?? {})[waiter.live] ?? waiter.default
    if ((waiter.failed ?? {})[state] !== undefined) {
      throw typed(waiter.failed[state], input.type + " " + input.physical + " ended in the state " + state)
    }
    if ((waiter.done ?? []).includes(state)) return current
    await time.sleep(waiter.intervalMs ?? 20)
    current = await call(input.config, "fake:GetResource", { type: input.type, physical: input.physical })
  }
  throw typed(waiter.timeout ?? "fake.WaiterTimeout", input.type + " " + input.physical + " did not finish in time", { transient: true })
}

export async function apply(input) {
  const def = merged(input)
  const config = input.config
  const meta = { key: input.key }
  const existing = await call(config, "fake:GetResource", { type: input.type, physical: input.physical, meta })
  const live = existing !== null && existing.state === "active"
  if (input.op === "create" && live && !input.recovering) {
    throw coded("E_OWNED", "a " + input.type + " named " + input.physical + " already exists and this stack doesn't own it")
  }
  // An update expects its resource. One that is gone stops the change: the plan showed an update, not a create,
  // and the next refresh and plan show the create (D23).
  if (input.op === "update" && !live && !def.effect) {
    throw coded("E_RESOURCE_GONE", "the " + input.type + " named " + input.physical + " that this update expects no longer exists")
  }
  // Observe, then ensure: a create that crashed after the cloud made the resource finds it here, and the put
  // below takes it over instead of making a second one.
  const recovered = input.op === "create" && live && input.recovering
  const unique = {}
  for (const field of def.driver.unique ?? []) {
    if (input.props[field] !== undefined) unique[field] = input.props[field]
  }
  // Bridge the gap until PutResource commits the create. Only an acknowledged effect gets a
  // receipt (a crash in RunEffect still replays, D28). Updates have no create nonce (D45).
  const receipt = def.effect && input.nonce ? { collection: "effectReceipts", item: { id: input.nonce } } : null
  if (def.effect && !recovered) {
    const delivered = receipt && await call(config, "fake:Query", { collection: receipt.collection, where: receipt.item })
    if (!delivered || delivered.length === 0) {
      await call(config, "fake:RunEffect", { type: input.type, physical: input.physical, run: input.props, meta })
      if (receipt) await call(config, "fake:PutData", receipt)
    }
  }
  let doc = await call(config, "fake:PutResource", {
    type: input.type,
    physical: input.physical,
    props: input.props,
    secretProps: Object.keys(def.props).filter((name) => {
      const prop = def.props[name]
      return typeof prop === "object" && prop !== null && prop.secret !== undefined && prop.secret !== false
    }),
    secrets: secretNames(def),
    rotate: def.driver.rotateOn !== undefined && input.op === "update" ? secretNames(def) : [],
    unique,
    live: input.op === "create" && !recovered ? def.driver.initial ?? {} : {},
    meta,
  })
  if (receipt) await call(config, "fake:PutData", { ...receipt, remove: true })
  if (def.driver.latencyMs !== undefined) await time.sleep(def.driver.latencyMs)
  for (const child of input.op === "create" ? def.driver.creates ?? [] : []) {
    // What the platform makes along with the resource: a project's default branch, say. It can be adopted.
    const props = {}
    for (const name of Object.keys(child.props ?? {})) {
      const value = child.props[name]
      props[name] = typeof value === "string" ? fill(value, doc) : value
    }
    await call(config, "fake:PutResource", { type: child.type, physical: fill(child.physical, doc), props })
  }
  if (def.driver.account !== undefined && input.op === "create") {
    // An account the cloud makes: the credentials that reach its parent reach it too.
    await call(config, "fake:PutData", { collection: "accounts", item: { id: doc.id, parent: doc.account, name: doc.physical } })
  }
  const secrets = doc.secrets
  doc = await waitFor(input, def, doc)
  return { outputs: outputsOf(def, { ...doc, secrets }), deferred: deferredOf(def, doc) }
}

export async function read(input) {
  const def = merged(input)
  const doc = await call(input.config, "fake:GetResource", { type: input.type, physical: input.physical })
  if (doc === null || doc.state !== "active") return null
  // A secret output can't be read back: the row's own handles stand for them.
  const outputs = outputsOf(def, { ...doc, secrets: {} })
  for (const name of secretNames(def)) delete outputs[name]
  return { physical: doc.physical, props: doc.props, outputs, deferred: deferredOf(def, doc) }
}

export async function destroy(input) {
  const def = merged(input)
  const config = input.config
  const meta = { key: input.key }
  const doc = await call(config, "fake:GetResource", { type: input.type, physical: input.physical, meta })
  // Already gone is success.
  if (doc === null) return { deleted: false }
  const blocked = def.driver.nonEmpty
  if (blocked !== undefined && ((doc.live ?? {})[blocked.live] ?? 0) > 0 && !doc.props[blocked.unless]) {
    throw typed(blocked.tag, input.physical + " is not empty")
  }
  const kind = def.delete.kind ?? "delete"
  if (kind === "none") return { deleted: false }
  const mode = kind === "archive" ? "archive" : kind === "scheduled" ? "schedule" : "delete"
  // A delete waiter: a dependency that is still letting go is retried, a real refusal is not.
  for (let attempt = 0; ; attempt++) {
    try {
      await call(config, "fake:DeleteResource", { type: input.type, physical: input.physical, mode, meta })
      break
    } catch (error) {
      if (error.transient !== true || attempt >= (def.driver.deleteRetries ?? 0)) throw error
    }
    await time.sleep(10)
  }
  if (def.effect) return { deleted: true }
  if (def.driver.account !== undefined) {
    await call(config, "fake:PutData", { collection: "accounts", item: { id: doc.id }, remove: true })
  }
  return { deleted: true, mode }
}

// Every read of the plugin, driven by its data. A driver with a function per read would export each by its name.
export async function query(input) {
  const rule = (input.def ?? {}).driver ?? {}
  const args = input.args ?? {}
  const config = input.config
  if (rule.secret) {
    return call(config, "fake:GetSecretValue", { id: args.id })
  }
  if (rule.token) {
    const minted = await call(config, "fake:MintToken", { audience: args[rule.token] ?? "" })
    return { token: minted.token, expiresIn: minted.expiresIn }
  }
  const where = {}
  for (const name of rule.match ?? Object.keys(args)) {
    if (args[name] !== undefined) where[name] = args[name]
  }
  let found
  if (rule.resource !== undefined) {
    found = (await call(config, "fake:FindResources", { type: rule.resource, where }))
      .filter((doc) => doc.state === "active")
      .map((doc) => ({ id: doc.id, name: doc.physical, ...doc.props, ...(doc.live ?? {}) }))
  } else {
    found = await call(config, "fake:Query", { collection: rule.collection, where })
  }
  if (rule.pick !== undefined) found = found.map((item) => item[rule.pick])
  if (rule.many) return found
  return found.length > 0 ? found[0] : null
}

// Who this machine's credentials are. FAKE_ACCOUNT is the login in use, FAKE_ACCOUNTS lists others it can reach,
// and an account the fake cloud made is reachable from its parent. The credential follows the target: when the
// config names an account one of them reaches, that one answers.
export async function callerIdentity(input) {
  const config = input.config ?? {}
  const others = (env.get("FAKE_ACCOUNTS") ?? "").split(",").filter((account) => account !== "")
  const login = env.get("FAKE_ACCOUNT") ?? others[0] ?? null
  if (login === null) throw typed("fake.NoCredentials", "FAKE_ACCOUNT is not set")
  const reachable = [login, ...others]
  for (const made of await call(config, "fake:Query", { collection: "accounts" })) {
    if (reachable.includes(made.parent)) reachable.push(made.id)
  }
  const user = env.get("FAKE_USER") ?? "dev"
  const tried = reachable.map((account) => ({
    step: "env",
    outcome: account === config.account ? "reaches" : "elsewhere",
    detail: "account " + account,
  }))
  const account = config.account !== undefined && reachable.includes(config.account) ? config.account : login
  return { account, principal: "arn:fake:iam::" + account + ":user/" + user, via: "env FAKE_ACCOUNT", tried }
}
