import assert from "node:assert/strict"
import { createHash } from "node:crypto"

const api = "edge.Service:api"
const instance = "edge~44136f"
const pending = field => ({ $pending: `${api}.${field}` })
const host = pending("host")
const ready = pending("ready")
const join = (...parts) => ({ $join: parts })
const at = line => `thermite.js:${line}`
const cases = []
export const seed = `const edge = thermite.plugin("./edge", {})
const api = edge.Service("api", { region: "east" })
`

function service(id, line, props = {}, deps = []) {
  return {
    key: `edge.Service:${id}`, type: "edge.Service", component: "", id, actions: ["create"],
    instance, ctx: "local", at: at(line), props, deps,
  }
}

// Every program starts with the same service. The seeded stage already has it in state.
// Expect only the changes, outputs, decisions and pins the case declares.
function add(name, body, expect, stage = "dev") {
  cases.push({
    name, stage, source: `${seed}${body}\n`,
    check({ status, plan }, { fingerprint, serial }) {
      const { extra = [], outputs = {}, cut, diagnostic, reads = {}, secrets = {} } =
        typeof expect === "function" ? expect(fingerprint) : expect
      const changes = stage === "seeded" ? extra : [service("api", 2, { region: "east" }), ...extra]
      assert.deepEqual(plan.diagnostics, diagnostic ? [diagnostic] : [])
      assert.equal(status, diagnostic ? 1 : 0)
      assert.equal(plan.stage, stage)
      if (stage === "seeded") assert.equal(plan.base.serial, serial)
      assert.match(plan.plan, /^sha256:[0-9a-f]{64}$/)
      assert.deepEqual(plan.cuts, cut ? [cut] : [])
      assert.equal(plan.complete, !cut)
      assert.deepEqual(plan.summary, { create: changes.length, update: 0, replace: 0, delete: 0, cuts: cut ? 1 : 0 })
      assert.deepEqual(plan.changes, changes)
      assert.deepEqual(plan.outputs, outputs)
      assert.deepEqual(plan.pins, { reads, secrets, outputs: {} })
    },
  })
}

function outputs(name, expression, expected) {
  add(name, `return ${expression}`, { outputs: expected })
}

function web(name, props, expected, deps = [api]) {
  add(name, `edge.Service("web", ${props})\nreturn {}`, { extra: [service("web", 3, expected, deps)] })
}

function derivedId(line, origin = `an output of ${api}`) {
  return {
    code: "E_ID_DERIVED", at: at(line),
    message: `the logical ID of this edge.Service is built from ${origin}`,
    fix: "key the resource by its index, or by a value that is known at plan: a literal, the stage, a read",
  }
}

const decision = what => `${what} on a value that is known after apply`
const operation = what => `${what} of a value that is known after apply`
const iteration = decision("a loop over it, a spread or a callback over it")
const computed = decision("a computed key")

function cut(name, body, field, why, line = 3) {
  add(name, body, { cut: {
    at: at(line), kind: "plain", why, needs: [`${api}.${field}`], producers: [api], undetermined: [], previews: [],
  } })
}

function branch(name, body, line, needs, yes, no = {}, why = decision("a branch (if or ?:)")) {
  add(name, body, { cut: {
    at: at(line), kind: "boolean", why, needs, producers: [api], undetermined: [],
    previews: [yes, no].map(({ changes = [], outputs = {} }, i) => ({
      assume: [{ at: at(line), value: i === 0 }], complete: true, changes, outputs,
    })),
  } })
}

outputs("pending", "{ host: api.host, ready: api.ready, count: api.replicas, first: api.routes[0] }",
  { host, ready, count: pending("replicas"), first: pending("routes[0]") })
outputs("optional-field", '{ host: api?.["host"] }', { host })
outputs("nullish", '{ host: api.host ?? "offline" }', { host })

cases.push({
  name: "repeated-declarations",
  stage: "dev",
  source: `${seed}const hosts = []
for (let i = 0; i < 2; i++) {
  const node = edge.Service("n" + i, { region: api.region, auth: thermite.secret("demo") })
  hosts.push(node.host)
}
edge.Service("web", { env: { hosts } })
return { hosts }
`,
  check({ status, plan }) {
    assert.equal(status, 0)
    assert.deepEqual(plan.diagnostics, [])
    const keys = ["edge.Service:n0", "edge.Service:n1"]
    const hosts = keys.map(key => ({ $pending: key + ".host" }))
    assert.deepEqual(plan.changes.map(c => c.at), [at(2), at(5), at(5), at(8)])
    assert.deepEqual(plan.changes.map(c => c.deps), [[], [api], [api], keys])
    const { pin, uses } = plan.pins.secrets["local:demo"]
    assert.match(pin.fingerprint, /^fp:.+/)
    assert.deepEqual(uses, keys.map(key => ({ key, path: "auth" })))
    for (const node of plan.changes.slice(1, 3)) {
      assert.deepEqual(node.props, { region: "east", auth: { $secret: "local:demo", fingerprint: pin.fingerprint } })
    }
    assert.deepEqual(plan.changes[3].props, { env: { hosts } })
    assert.deepEqual(plan.outputs, { hosts })
  },
})

web("nested-env", "{ env: { endpoints: [api.host, api.routes[1]], ready: api.ready } }",
  { env: { endpoints: [host, pending("routes[1]")], ready } })
web("template", '{ url: `https://${api.host}/${api.region}/${api.host}` }',
  { url: join("https://", host, "/east/", host) })
web("concat", '{ url: "https://" + api.host + ":" + api.replicas }',
  { url: join("https://", host, ":", pending("replicas")) })
outputs("json", "{ json: JSON.stringify({ url: api.host }) }", { json: join('{"url":"', host, '"}') })
web("echo", "{ region: api.region }", { region: "east" })
web("known-method", "{ region: api.region.toUpperCase() }", { region: "EAST" })
web("same-literal", '{ region: "east" }', { region: "east" }, [])

add("known-id", 'edge.Service("web-" + api.region, {})', { diagnostic: derivedId(3) })
add("known-method-id", 'const suffix = api.region.toUpperCase()\nedge.Service("web-" + suffix, {})', { diagnostic: derivedId(4) })
add("pending-id", 'edge.Service(`web-${api.host}`, {})', { diagnostic: derivedId(3, `${api}.host, a resource output`) })

branch("repeat-test", `if (api.ready) edge.Service("blue", {})
if (api.ready) edge.Service("log", {})
return {}`, 3, [`${api}.ready`], { changes: [service("blue", 3), service("log", 4)] })
branch("comparison-place", `if (
  api.replicas > 1
) edge.Service("scale", {})
return {}`, 4, [`${api}.replicas`], { changes: [service("scale", 5)] })
branch("ternary", 'return { pool: api.ready ? "blue" : "green" }', 3, [`${api}.ready`],
  { outputs: { pool: "blue" } }, { outputs: { pool: "green" } })
branch("short-circuit", "return { endpoint: api.ready && api.host }", 3, [`${api}.ready`],
  { outputs: { endpoint: host } }, { outputs: { endpoint: ready } }, decision("&& or ||"))
cut("computed-key", 'return { tags: { [api.host]: "api" } }', "host", computed)
cut("list-length", "return { count: api.routes.length }", "routes", ".length of a list whose length is known after apply")
cut("iterate", 'for (const route of api.routes) edge.Service(route, {})', "routes", iteration)
cut("arithmetic", "return { capacity: api.replicas + 1 }", "replicas", operation("+"))
cut("method-place", "const url = api.host\nreturn { prefix: url.slice(0, 3) }", "host", operation("String.prototype.slice"), 4)
cut("array-join", 'return { url: ["https:", "", api.host].join("/") }', "host", operation("Array.prototype.join"))

function handleProp(path, fingerprint) {
  return {
    extra: [service("web", 3, { [path]: { $secret: "local:demo", fingerprint } })],
    secrets: { "local:demo": {
      status: "new", pin: { by: "fingerprint", fingerprint }, uses: [{ key: "edge.Service:web", path }],
    } },
  }
}

add("handle", 'edge.Service("web", { auth: thermite.secret("demo") })\nreturn {}', fp => handleProp("auth", fp))
for (const [name, expression, expected] of [
  ["handle-template", '`Bearer ${thermite.secret("demo")}`', ref => join("Bearer ", ref)],
  ["handle-json", 'JSON.stringify({ token: thermite.secret("demo") })', ref => join('{"token":"', { ...ref, json: 1 }, '"}')],
  ["handle-pending", '"https://" + thermite.secret("demo") + "@" + api.host', ref => join("https://", ref, "@", host)],
]) {
  add(name, `return { auth: ${expression} }`, fingerprint => ({
    outputs: { auth: expected({ $secret: "local:demo", fingerprint }) },
    secrets: { "local:demo": {
      status: "new", pin: { by: "fingerprint", fingerprint }, uses: [{ output: "auth" }],
    } },
  }))
}
add("handle-branch", 'const token = thermite.secret("demo")\nif (token) edge.Service("web", {})', {
  diagnostic: {
    code: "E_SECRET_BRANCH", at: at(4), message: "a branch (if or ?:) on a secret handle (local:demo)",
    fix: "branch on something else. No call returns a secret's value",
  },
})
add("handle-prop", 'edge.Service("web", { url: thermite.secret("demo") })', fp => ({
  ...handleProp("url", fp),
  // The last expression returns the web record even though its prop is rejected.
  outputs: {
    host: { $pending: "edge.Service:web.host" }, ready: { $pending: "edge.Service:web.ready" },
    region: null, replicas: { $pending: "edge.Service:web.replicas" }, routes: { $pending: "edge.Service:web.routes" },
  },
  diagnostic: {
    code: "E_SECRET_LEAK", at: at(3), key: "edge.Service:web",
    message: "prop url of edge.Service doesn't accept secrets, and it holds a handle",
    fix: "use a prop that accepts secrets",
  },
}))

// Stable read IDs for the fixed arguments. Hash the fake's expected answer, not the plan.
function readPin(id, line, host, result) {
  const hash = "sha256:" + createHash("sha256").update(JSON.stringify(result)).digest("hex")
  return { [`edge.getZone#${id}`]: { instance, at: at(line), args: { host }, hash } }
}

const zoneRead = "read:edge.getZone#f8267ce2"
const zone = { $pending: `${zoneRead}.name` }
add("read-id", `const zone = edge.getZone({ host: "api.example.test" })
edge.Service("cache-" + zone.name, {})
return {}`, {
  extra: [service("cache-east", 4)],
  reads: readPin("0f71563a", 3, "api.example.test", { name: "east" }),
})
add("pending-read", `const zone = edge.getZone({ host: api.host })
edge.Service("cache", { region: zone.name })
return { zone: zone.name }`, {
  extra: [service("cache", 4, { region: zone }, [api])], outputs: { zone },
})
add("missing-read", `function lookup(host) {
  return edge.getZone({ host })
}
return lookup("missing")`, {
  reads: readPin("9586e1f6", 4, "missing", null),
  diagnostic: {
    code: "E_NOT_FOUND", at: at(4), instance, message: 'edge.getZone found nothing for {"host":"missing"}',
    fix: "create what the read looks for, or use the find form and handle null",
    tried: [{ step: "edge.getZone", outcome: "missing", detail: "in local" }],
  },
})

outputs("schema-answers", "{ kind: typeof api.host, absent: api.host === null, flag: typeof api.ready }",
  { kind: "string", absent: false, flag: "boolean" })
outputs("numeric-string", "{ count: String(api.replicas) }", { count: pending("replicas") })
cut("map-routes", "return { paths: api.routes.map(route => route.path) }", "routes", ".map of a list whose length is known after apply")
branch("method-preview", `const blue = api.host.startsWith("blue")
return { pool: blue ? "blue" : "green" }`, 4, [`${api}.host`],
  { outputs: { pool: "blue" } }, { outputs: { pool: "green" } })
branch("repeat-comparison", `if (api.replicas > 1) edge.Service("backup", {})
if (api.replicas > 1) edge.Service("balancer", {})
return {}`, 3, [`${api}.replicas`], { changes: [service("backup", 3), service("balancer", 4)] })
add("two-origins", `const other = edge.Service("other", {})
edge.Service("proxy", { url: api.host + ":" + other.host })
return {}`, {
  extra: [
    service("other", 3),
    service("proxy", 4, { url: join(host, ":", { $pending: "edge.Service:other.host" }) }, [api, "edge.Service:other"]),
  ],
})
branch("read-preview", `const zone = edge.getZone({ host: api.host })
if (zone.name === "east") edge.Service("east", {})
return {}`, 4, [zoneRead, zone.$pending], { changes: [service("east", 4)] })

// A fixed key can carry pending data; a pending key decides the shape of the object.
web("entries-known", '{ env: Object.fromEntries([["REGION", api.region]]) }', { env: { REGION: "east" } })
web("entries-value", '{ env: Object.fromEntries([["HOST", api.host]]) }', { env: { HOST: host } })
cut("entries-key", 'return { tags: Object.fromEntries([[api.host, "web"]]) }', "host", computed)
cut("switch", `switch (api.host) {
  case "blue": return { pool: "blue" }
  default: return { pool: "default" }
}`, "host", decision("a switch"))
add("destructure-known-list", "const [first] = [api.host]\nreturn { first }", { outputs: { first: host } })
cut("destructure-pending-list", "const [first] = api.routes\nreturn { first }", "routes", iteration)
cut("destructure-rest", "const routes = api.routes\nconst [first, ...rest] = routes\nreturn { first, rest }", "routes", iteration, 4)
outputs("list-json", "{ json: JSON.stringify({ routes: api.routes }) }",
  { json: join('{"routes":"', pending("routes"), '"}') })

add("state-output", `if (api.ready) edge.Service("web", { url: "https://" + api.host })
return { first: api.routes[0], count: api.replicas }`, {
  outputs: { first: "/health", count: 2 },
  extra: [service("web", 3, { url: "https://api.example.test" }, [api])],
}, "seeded")
add("state-id", 'edge.Service("cache-" + api.host, {})', { diagnostic: derivedId(3) }, "seeded")

export default cases
