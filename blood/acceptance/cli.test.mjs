// Run with node --test blood/acceptance/cli.test.mjs. Each command starts a fresh host.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const binary = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))
const dev = ["--stage", "dev"]

function project(t) {
  // Keep the store on disk even when /tmp is a tmpfs.
  const home = mkdtempSync(join(homedir(), ".thermite-cli-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, "shop")
  mkdirSync(cwd)
  const path = name => join(cwd, name)
  const cachePath = name => join(home, ".cache/thermite", name)
  const read = name => readFileSync(path(name), "utf8")
  const write = (name, text) => {
    mkdirSync(dirname(path(name)), { recursive: true })
    writeFileSync(path(name), text)
  }
  function run(status, ...args) {
    const result = spawnSync(binary, args, {
      cwd, encoding: "utf8", timeout: 30_000,
      env: { HOME: home, PATH: process.env.PATH, TZ: "JST-9" },
    })
    if (result.error) throw result.error
    assert.equal(result.status, status, `${args.join(" ")} (${result.signal})\n${result.stdout}${result.stderr}`)
    return result
  }
  function output(status, ...args) {
    const { stdout, stderr } = run(status, ...args, "--json")
    assert.equal(stderr, "")
    return stdout.trim()
  }
  const json = (...args) => JSON.parse(output(0, ...args))
  function refused(code, ...args) {
    const { diagnostics } = JSON.parse(output(1, ...args))
    assert.equal(diagnostics.length, 1, JSON.stringify(diagnostics))
    const [d] = diagnostics
    assert.equal(d.code, code, JSON.stringify(d))
    assert.match(d.fix, /\S/)
    return d
  }
  function outcome(status, command, ...args) {
    return output(status, command, ...dev, ...args).split("\n").map(line => JSON.parse(line)).at(-1)
  }
  function converge(command, ...args) {
    const result = outcome(0, command, ...args)
    assert.equal(result.outcome, "converged")
    assert.deepEqual(result.failed, [])
    return result
  }
  return { path, cachePath, read, write, run, output, outcome, json, refused, converge }
}

test("a project boundary isolates nested fixtures from the enclosing lock in both directions", t => {
  const { write, json, read } = project(t)
  json("init")
  const lock = read("thermite.lock")
  write("fixtures/.thermiteignore", "")
  write("fixtures/broken/thermite.js", "thermite.plugin(")
  for (const directory of ["fixtures/demo", "target/demo"]) {
    write(directory + "/thermite.js", 'const p = thermite.plugin("thermite:random")')
    const nested = json("lock", "--dir", directory)
    assert.notEqual(nested.project.id, JSON.parse(lock).id)
    assert.equal(read("thermite.lock"), lock)
  }
  json("lock")
  assert.equal(read("thermite.lock"), lock)
})

test("entry exports become stack outputs after apply; helper exports stay private", t => {
  const { write, json, converge, refused } = project(t)
  json("init")
  write("lib.js", 'export function getName() { return "photos" }')
  write("thermite.js", `import { getName } from "./lib.js"
const random = thermite.plugin("thermite:random")
const name = getName()
export { name as album }
export const key = random.Id("id", { byteLength: 4 }).hex`)
  json("lock")
  converge("apply")
  const { outputs } = json("status", ...dev)
  assert.deepEqual(Object.keys(outputs).sort(), ["album", "key"])
  assert.equal(outputs.album, "photos")
  assert.match(outputs.key, /^[0-9a-f]{8}$/)
  write("thermite.js", "export const a = 1\nif (thermite.stage) return { b: 2 }")
  assert.equal(refused("E_OUTPUTS", "plan", ...dev).at, "thermite.js:2")
})

test("init in an existing app and a nested TS stack share identity but not state or output", t => {
  const { path, read, write, json, run, refused, converge } = project(t)
  write(".gitignore", "node_modules/")
  write("src/app.js", "export const App = () => <div />\n")
  const root = json("init")
  assert.match(root.project.id, /^prj_/)
  assert.equal(read(".gitignore"), "node_modules/\n.thermite/\n*.thermite-build.json\n")
  const lock = read("thermite.lock")
  const api = ["--dir", "services/api"]
  mkdirSync(path("services/api"), { recursive: true })
  const child = json("init", "--ts", ...api)
  assert.deepEqual(child.project, root.project)
  assert.deepEqual(child.wrote, ["thermite.ts"])
  assert.equal(child.stack, "services/api")
  assert.equal(existsSync(path("services/api/thermite.lock")), false)
  assert.equal(read("thermite.lock"), lock)
  assert.match(run(0, "apply", ...dev, "-y").stdout, /converged: 2 applied/)
  converge("apply", ...api)
  for (const [dir, stack, flags] of [["", "_root", []], ["services/api/", "services__api", api]]) {
    const { outputs, serial } = json("status", ...dev, ...flags)
    assert.match(outputs.id, /^[0-9a-f]+$/)
    assert.equal(outputs.path, "out/dev/hello.txt")
    assert.equal(read(dir + outputs.path), `hello from dev, ${outputs.id}\n`)
    assert.equal(JSON.parse(read(`.thermite/state/${stack}/dev.json`)).serial, serial)
  }
  write("services/api/thermite.ts", "return { mine: true }\n")
  refused("E_INIT_EXISTS", "init", ...api)
  assert.equal(read("services/api/thermite.ts"), "return { mine: true }\n")
  assert.equal(existsSync(path("services/api/thermite.js")), false)
  assert.match(run(0, "destroy", ...dev, "--yes").stdout, /converged/)
  assert.equal(existsSync(path("out/dev/hello.txt")), false)
  assert.ok(existsSync(path("services/api/out/dev/hello.txt")))
})

test("the --dir fix works verbatim and creates a stage only on the selected stack", t => {
  const { write, json, refused, run } = project(t)
  write("thermite.js", "return {}\n")
  write("api/thermite.js", "return { stage: thermite.stage }\n")
  json("lock")
  const flags = [...dev, "--dir", "api"]
  const d = refused("E_STAGE_UNKNOWN", "plan", ...flags)
  assert.equal(d.fix, "run thermite stage new dev --dir api")
  const text = run(1, "plan", ...flags)
  assert.equal(text.stdout, "")
  assert.equal(text.stderr, `${d.code}: ${d.message} Fix: ${d.fix}\n`)
  assert.equal(json(...d.fix.split(" ").slice(2)).stack, "api")
  assert.deepEqual(json("plan", ...flags).outputs, { stage: "dev" })
  for (const command of ["plan", "apply", "destroy", "refresh", "status", "abort"]) {
    assert.equal(refused("E_STAGE_UNKNOWN", command, ...dev).fix, "run thermite stage new dev")
  }
  assert.deepEqual(json("stage", "list").stages, [])
})

test("forcing a consumer out releases its producer, drops backups and plans, and leaves the file", t => {
  const { path, write, read, json, refused, converge, outcome } = project(t)
  const app = ["--dir", "app"]
  write("thermite.js", `const random = thermite.plugin("thermite:random", {})
return { id: random.Id("id", { byteLength: 4 }).hex }`)
  write("app/thermite.js", `const core = thermite.outputs("..", { stage: thermite.stage })
const file = thermite.plugin("thermite:file", {})
file.File("note", { path: "note.txt", content: core.id })`)
  json("lock")
  json("stage", "new", "dev")
  json("stage", "new", "dev", ...app)
  const entry = read("app/thermite.js")
  write("app/thermite.js", entry.replace(", { stage: thermite.stage }", ""))
  const missing = refused("E_OPTION", "plan", ...dev, ...app)
  assert.equal(missing.at, "thermite.js:1")
  assert.match(missing.fix, /\{ stage: thermite.stage \}/)
  write("app/thermite.js", entry)
  const before = converge("apply")
  converge("apply", ...app)
  const { id } = json("status", ...dev).outputs
  assert.equal(read("app/note.txt"), id)
  const held = outcome(1, "destroy")
  assert.equal(held.diagnostics[0].code, "E_HAS_CONSUMERS")
  assert.deepEqual(held.diagnostics[0].consumers, { "app@dev": ["id"] })
  refused("E_STAGE_NOT_EMPTY", "stage", "rm", "dev", ...app)
  const records = ["state/app/dev.json", "state/app/dev.json.bak", "plans/app/dev"]
  for (const record of records) assert.ok(existsSync(path(".thermite/" + record)), record)
  const forced = json("stage", "rm", "dev", "--force", ...app)
  assert.deepEqual(forced.left.map(x => x.key), ["file.File:note"])
  for (const record of records) assert.equal(existsSync(path(".thermite/" + record)), false, record)
  assert.equal(read("app/note.txt"), id)
  const destroyed = converge("destroy")
  assert.ok(destroyed.serial > before.serial)
  const state = json("status", ...dev)
  assert.equal(state.serial, destroyed.serial)
  assert.equal(state.resources, 0)
  assert.deepEqual(state.outputs, {})
  assert.deepEqual(json("stage", "rm", "dev").stages, [])
})

test("rename changes physical names only for new rows; shipped plugins survive a missing cache", t => {
  const { cachePath, read, write, json, converge } = project(t)
  const program = `const random = thermite.plugin("thermite:random", {})
random.Id("a", { byteLength: 2 })\n`
  write("thermite.js", program)
  const { project: original } = json("lock")
  json("stage", "new", "dev")
  converge("apply")
  const physical = key => JSON.parse(read(".thermite/state/_root/dev.json")).rows["random.Id:" + key].physical
  const first = physical("a")
  assert.match(first, /^shop-dev-a-/)
  assert.deepEqual(json("rename", "store").project, { id: original.id, name: "store" })
  rmSync(cachePath("packs"), { recursive: true })
  assert.deepEqual(json("plan", ...dev).changes, [])
  write("thermite.js", program + `random.Id("b", { byteLength: 2 })\n`)
  converge("apply")
  assert.equal(physical("a"), first)
  assert.match(physical("b"), /^store-dev-b-/)
})

test("a foreign backend stops stage commands before local state is made, until reset", t => {
  const { path, read, write, json, refused } = project(t)
  write("thermite.js", "return { local: true }\n")
  json("lock")
  const lock = JSON.parse(read("thermite.lock"))
  write("thermite.lock", JSON.stringify({ ...lock, backend: "s3://state-bucket" }))
  for (const command of ["plan", "apply", "destroy", "refresh", "status"]) {
    refused("E_BACKEND", command, ...dev)
  }
  assert.equal(existsSync(path(".thermite/state")), false)
  json("backend", "set", "local")
  json("stage", "new", "dev")
  assert.deepEqual(json("plan", ...dev).outputs, { local: true })
})

test("TS and JS imports run together; erasure keeps declaration and diagnostic lines", t => {
  const { write, read, json, refused, converge } = project(t)
  write("lib/services.ts", `export interface Service { name: string; port?: number }
export const services: Service[] = [{ name: "api", port: 8080 }]\n`)
  write("lib/plain.js", `export const stamp = "v1"\n`)
  const program = `import { type Service, services } from "./lib/services.ts"
import { stamp } from "./lib/plain.js"
declare const thermite: any
const file = thermite.plugin("thermite:file", {})
function write<T extends Service>(service: T, suffix?: string): number {
  file.File(service.name, { path: service.name + ".txt", content: stamp + (suffix ?? "") })
  return service.port!
}
return { ports: services.map((s: Service) => write<Service>(s)) }\n`
  write("thermite.ts", program)
  assert.deepEqual(json("lock").added, ["thermite:file"])
  json("stage", "new", "dev")
  const plan = json("plan", ...dev)
  assert.deepEqual(plan.outputs.ports, [8080])
  assert.equal(plan.changes[0].at, "thermite.ts:6")
  converge("apply")
  assert.equal(read("api.txt"), "v1")
  assert.deepEqual(json("plan", ...dev).changes, [])
  write("thermite.ts", program.replace("content:", "contnet: 1, content:"))
  assert.equal(refused("E_UNKNOWN_PROP", "plan", ...dev).at, "thermite.ts:6")
  write("thermite.ts", program)
  write("lib/services.ts", read("lib/services.ts") + "export enum Size { Small, Large }\n")
  const d = refused("E_TYPESCRIPT", "plan", ...dev)
  assert.equal(d.at, "lib/services.ts:3")
  assert.match(d.fix, /as an object/)
})

test("plan rejects indirect clock and random calls at their origin; supplied dates stay UTC", t => {
  const { write, json, refused } = project(t)
  write("lib/stamp.js", "const clock = Date\nexport const stamp = () =>\n  clock.now()\n")
  write("thermite.js", `import { stamp } from "./lib/stamp.js"\nreturn { at: stamp() }\n`)
  json("lock")
  json("stage", "new", "dev")
  assert.equal(refused("E_NONDETERMINISTIC", "plan", ...dev).at, "lib/stamp.js:3")
  write("thermite.js", "const { random: draw } = Math\nreturn { n: draw() }\n")
  assert.equal(refused("E_NONDETERMINISTIC", "plan", ...dev).at, "thermite.js:2")
  write("thermite.js", `let n = 0
try { n = [Math][0].random() } catch { n = 4 }
return { n, date: new Date(2026, 0, 1).toISOString(), noon: Date.parse("2026-01-01T12:00:00") }`)
  assert.deepEqual(json("plan", ...dev).outputs, { n: 4, date: "2026-01-01T00:00:00.000Z", noon: 1767268800000 })
})

test("one plan locates every plugin refusal and distinguishes schema failures", t => {
  const { write, json, output } = project(t)
  write("thermite.js", `const file = thermite.plugin("thermite:file", {})
const random = thermite.plugin("thermite:random", {})
const command = thermite.plugin("thermite:command", {})
file.File("mode", { path: "out/a", content: "a", mode: "rw" })
random.Id("zero", { byteLength: 0 })
command.Command("empty", { run: [] })
command.Command("number", { run: ["true"], env: { N: 3 } })`)
  json("lock")
  json("stage", "new", "dev")
  const { diagnostics } = JSON.parse(output(1, "plan", ...dev))
  assert.deepEqual(diagnostics.map(d => [d.at, d.key, d.code]).sort(), [
    ["thermite.js:4", "file.File:mode", "E_PLUGIN_REFUSED"],
    ["thermite.js:5", "random.Id:zero", "E_PLUGIN_REFUSED"],
    ["thermite.js:6", "command.Command:empty", "E_PLUGIN_REFUSED"],
    ["thermite.js:7", "command.Command:number", "E_PROP_TYPE"],
  ])
  for (const d of diagnostics) assert.match(d.fix, /\S/)
  assert.equal(diagnostics.find(d => d.code === "E_PROP_TYPE").message, "prop env.N of command.Command takes a string")
})

const service = {
  props: {
    name: { type: "string", required: true },
    site: { type: "any" },
    ports: { type: { list: { object: {
      port: { type: "number", required: true },
      protocol: { enum: ["tcp", "udp"] },
    } } } },
    bindings: { type: { map: { by: "type", union: {
      kv: { object: { id: { type: "string", required: true } } },
      secret: { object: { text: { type: "string", required: true, secret: true } } },
    } } } },
    kind: { type: "string" },
    data: { type: { on: "kind", union: {
      srv: { object: { port: "number" } },
      caa: { object: { tag: "string" } },
    } } },
  },
  outputs: {
    endpoint: { type: { object: {
      host: "string", zones: { list: { object: { name: "string", weight: "number" } } },
    } } },
  },
  recovery: "upsert",
}
const region = {
  kind: "read",
  args: { name: { type: "string", required: true }, limit: "number" },
  result: { object: { zones: { list: { object: { name: "string", state: "string" } } } } },
}

function shopPlugin({ write }) {
  write("plugins/shop/manifest.json", JSON.stringify({ name: "shop", contract: 1, config: {}, ctx: "local" }))
  write("plugins/shop/types.json", JSON.stringify({ "shop.store.Service": service, "shop.getRegion": region }))
  write("plugins/shop/driver.js", `export async function apply({ props }) {
  return { outputs: { endpoint: { host: props.name + ".internal", zones: [{ name: "a" }] } } }
}
export async function read({ row }) { return { props: row.inputs, outputs: row.outputs } }
export async function destroy() {}
export async function getRegion({ args }) { return { zones: [{ name: args.name + "a" }] } }
`)
}

test("a plugin's component gets its own instance and imports the plugin's files", t => {
  const p = project(t)
  const { write, json, refused } = p
  json("init")
  shopPlugin(p)
  write("plugins/shop/lib/names.js", `import { suffix } from "./suffix.js"\nexport const named = id => id + suffix\n`)
  write("plugins/shop/lib/suffix.js", `export const suffix = "-" + thermite.stage\n`)
  write("plugins/shop/components.js", `import { named } from "./lib/names.js"
export function Site(id, args, shop) {
  return thermite.component(id, () => {
    const service = shop.store.Service("service", { name: named(id) })
    return { endpoint: service.endpoint }
  })
}
`)
  write("thermite.js", `const shop = thermite.plugin("./plugins/shop", {})\nexport const site = shop.Site("blog", {})\n`)
  json("lock")
  const { changes } = json("plan", ...dev)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].key, "shop.store.Service:blog/service")
  assert.equal(changes[0].props.name, "blog-dev")
  write("plugins/shop/components.js", `import { secret } from "../../thermite.js"\nexport function Site() { return secret }\n`)
  json("lock")
  assert.match(refused("E_IMPORT", "plan", ...dev).message, /plugin shop has no file \.\.\/\.\.\/thermite\.js/)
  write("plugins/shop/components.js", `export function Site() { return thermite.plugin("./plugins/shop", {}) }\n`)
  json("lock")
  assert.match(refused("E_PLUGIN_SOURCE", "plan", ...dev).message, /components load no plugin/)
  write("plugins/shop/components.js", `import { named } from "./lib/names.js"\nexport function Site(id) { return named(id) }\n`)
  write("thermite.js", `import { named } from "plugin:shop/lib/names.js"\nconst shop = thermite.plugin("./plugins/shop", {})\nexport const site = shop.Site("blog", {}) + named("x")\n`)
  json("lock")
  assert.match(refused("E_IMPORT", "plan", ...dev).message, /plugin:shop\/lib\/names\.js.*not a file of this program/)
})

test("source paths follow importing files, assets follow the stack, and only lock updates the shared pin", t => {
  const p = project(t)
  const { cachePath, write, read, json, refused } = p
  shopPlugin(p)
  const app = ["--dir", "services/app"]
  write("services/app/site/index.html", "<p>hello</p>")
  write("shared/plugins.js", `export const shop = thermite.plugin("../plugins/shop", {})\n`)
  const entry = `import { shop } from "../../shared/plugins.js"
const source = "../../plugins/shop"
const again = thermite.plugin(source, {})
shop.store.Service("site", { name: "site", site: thermite.asset("./site") })
again.store.Service("other", { name: "other" })\n`
  write("services/app/thermite.js", entry)
  const source = "./plugins/shop"
  const locked = json("lock")
  assert.deepEqual(Object.keys(locked.plugins), [source])
  const { hash } = locked.plugins[source]
  assert.match(hash, /^sha256:[a-f0-9]{64}$/)
  json("stage", "new", "dev", ...app)
  const plan = () => json("plan", ...dev, ...app)
  const { changes, plugins } = plan()
  assert.equal(changes.length, 2)
  assert.equal(changes.find(c => c.key === "shop.store.Service:site").props.site.$asset, "./site")
  assert.deepEqual(plugins.shop, { source, hash })
  write("services/app/thermite.js", entry.replace("shop.store.Service", "shop.Service"))
  const d = refused("E_UNKNOWN_TYPE", "plan", ...dev, ...app)
  assert.equal(d.at, "thermite.js:4")
  assert.match(d.fix, /instance\.store\.Service/)
  write("services/app/thermite.js", entry)
  const driver = "plugins/shop/driver.js"
  write(driver, read(driver).replace(".internal", ".local"))
  assert.equal(plan().plugins.shop.hash, hash)
  rmSync(cachePath("packs"), { recursive: true })
  assert.equal(refused("E_PROVIDER_UNLOCKED", "plan", ...dev, ...app).fix, "run thermite lock")
  const updated = json("lock")
  assert.deepEqual(updated.added, [source])
  assert.notEqual(updated.plugins[source].hash, hash)
  assert.equal(plan().plugins.shop.hash, updated.plugins[source].hash)
})

function schemaProject(t) {
  const p = project(t)
  shopPlugin(p)
  const program = body => p.write("thermite.js", `const shop = thermite.plugin("./plugins/shop", {})\n${body}\n`)
  program("")
  p.json("lock")
  p.json("stage", "new", "dev")
  return { ...p, program }
}

test("schema preserves nested fields and discriminators; a malformed replacement cannot repin", t => {
  const { json, read, write, refused } = schemaProject(t)
  const schema = json("schema", "shop.store.Service")
  assert.deepEqual(schema.props, service.props)
  assert.deepEqual(schema.outputs, service.outputs)
  const readSchema = json("schema", "shop.getRegion")
  assert.deepEqual(readSchema.result, region.result)
  assert.deepEqual(readSchema.args.limit, { type: "number" })
  const lock = read("thermite.lock")
  write("plugins/shop/types.json", JSON.stringify({
    "shop.store.Service": { props: { ports: { type: { list: "port" } } }, outputs: {} },
  }))
  assert.match(refused("E_PLUGIN_LOAD", "lock").message, /shop\.store\.Service prop ports: "port" is not a type/)
  assert.equal(read("thermite.lock"), lock)
})

test("nested declarations and read arguments report the failing path and repair", t => {
  const { program, refused } = schemaProject(t)
  for (const [prop, code, message, fix] of [
    ["ports: [{ port: 443 }, { port: '53' }]", "E_PROP_TYPE", "ports[1].port of shop.store.Service takes a number", "pass a number"],
    ["ports: [{ protocol: 'tcp' }]", "E_MISSING_PROP", "ports[0] of shop.store.Service needs the field port", "add port"],
    ["bindings: { CACHE: { type: 'queue' } }", "E_PROP_TYPE", 'bindings.CACHE.type of shop.store.Service is "queue", and it takes one of: kv, secret', "use one of: kv, secret"],
    ["bindings: { TOKEN: { type: 'secret', text: 'literal' } }", "E_SECRET_LITERAL", "bindings.TOKEN.text of shop.store.Service requires a secret handle, and it holds a literal", "read the value from a secret store. Never write a secret in a program"],
    ["kind: 'srv', data: { tag: 'x' }", "E_UNKNOWN_PROP", "data of shop.store.Service has no field tag", "use one of: port"],
  ]) {
    program(`shop.store.Service("web", { name: "web", ${prop} })`)
    const d = refused(code, "plan", ...dev)
    assert.equal(d.at, "thermite.js:2")
    assert.equal(d.message, "prop " + message)
    assert.equal(d.fix, fix)
  }
  program(`shop.getRegion({ name: "eu", limit: "3" })`)
  assert.equal(refused("E_PROP_TYPE", "plan", ...dev).message, "argument limit of shop.getRegion takes a number")
})

test("declared but absent fields are optional; undeclared fields fail on pending and applied records", t => {
  const { program, json, refused, converge } = schemaProject(t)
  const declarations = `const web = shop.store.Service("web", { name: "web" })
const region = shop.getRegion({ name: "eu" })\n`
  const good = declarations + `shop.store.Service("api", { name: web.endpoint.zones[0].name })
return { host: web.endpoint.host, zone: region.zones[0].name, state: region.zones[0].state ?? "unknown" }`
  program(good)
  const plan = json("plan", ...dev)
  assert.equal(plan.outputs.zone, "eua")
  assert.equal(plan.outputs.state, "unknown")
  assert.deepEqual(plan.changes.find(c => c.key === "shop.store.Service:api").props.name,
    { $pending: "shop.store.Service:web.endpoint.zones[0].name" })
  for (const applied of [false, true]) {
    if (applied) {
      program(good)
      converge("apply")
      assert.equal(json("status", ...dev).outputs.host, "web.internal")
    }
    for (const [expr, message, fix] of [
      ["web.endpoint.zones[0].nam", "shop.store.Service:web.endpoint.zones[0] has no field nam", "use one of: name, weight"],
      ["region.zones[0].stat", "the result of shop.getRegion.zones[0] has no field stat", "use one of: state, name"],
    ]) {
      program(declarations + `return { x: ${expr} }`)
      const d = refused("E_NO_SUCH_ATTR", "plan", ...dev)
      assert.equal(d.at, "thermite.js:4")
      assert.equal(d.message, message)
      assert.equal(d.fix, fix)
    }
  }
})

test("refresh --check distinguishes clean, gone and unreadable; only --write forgets a missing file", t => {
  const { path, write, read, json, output, converge } = project(t)
  write("thermite.js", `const file = thermite.plugin("thermite:file", {})
file.File("note", { path: "note.txt", content: "one", mode: "644" })`)
  json("lock")
  json("stage", "new", "dev")
  converge("apply")
  const check = status => JSON.parse(output(status, "refresh", ...dev, "--check"))
  assert.deepEqual(check(0).drift, [])
  const state = read(".thermite/state/_root/dev.json")
  rmSync(path("note.txt"))
  mkdirSync(path("note.txt"))
  const unreadable = check(1)
  assert.equal(unreadable.failed[0].code, "file.NotAFile")
  assert.deepEqual(unreadable.drift, [])
  rmSync(path("note.txt"), { recursive: true })
  assert.deepEqual(check(2).drift, [{ key: "file.File:note", status: "gone" }])
  assert.equal(read(".thermite/state/_root/dev.json"), state)
  assert.deepEqual(json("plan", ...dev).changes, [])
  json("refresh", ...dev, "--write")
  assert.equal(json("plan", ...dev).summary.create, 1)
  converge("apply")
  assert.equal(read("note.txt"), "one")
})

test("the syntax repair for a typed JS file works after moving it to TS", t => {
  const { path, write, json, refused } = project(t)
  write("thermite.js", "return {}\n")
  json("lock")
  json("stage", "new", "dev")
  const typed = "const port: number = 8080\nreturn { port }\n"
  write("thermite.js", typed)
  assert.match(refused("E_SYNTAX", "plan", ...dev).fix, /name the file \.ts/)
  write("thermite.ts", typed)
  refused("E_ENTRY_AMBIGUOUS", "plan", ...dev)
  rmSync(path("thermite.js"))
  assert.deepEqual(json("plan", ...dev).outputs, { port: 8080 })
})

test("the continuation returned by an incomplete apply can be used directly", t => {
  const { json, write, outcome, converge } = project(t)
  json("init")
  write("thermite.js", `const random = thermite.plugin("thermite:random", {})
const id = random.Id("first", { byteLength: 12 }).hex
const map = { [id]: true }
return { second: random.Id("second", { byteLength: 12 }).hex, map }
`)
  json("lock")
  const first = outcome(3, "apply")
  assert.equal(first.outcome, "incomplete")
  assert.equal(first.next.summary.create, 1)
  const second = converge("apply", "--plan", first.next.plan)
  assert.deepEqual(second.applied.map(change => change.key), ["random.Id:second"])
})
