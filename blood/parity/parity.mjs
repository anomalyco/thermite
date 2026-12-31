#!/usr/bin/env node
// Default: prepare projects with Blood and compare real commands to the historical contracts.
// --recovery runs the operations crash audit separately. See README.md.
// --reference <bin> (legacy --rust) enables differential runs. Only this mode records new
// expectations; --bundle <dir> can keep matching setup, tapes and results outside the checkout.
// A case may also name `env` (variables for every command of the case, set for both binaries), `write` (files made in
// the case's directory before anything runs) and `server` (see server.mjs: a server of archives on this machine, one per
// side, started before the case and stopped after). `$SERVER` in args, env, written files and setup is the server's
// base URL, which the output shows as `<server>`; the requests it got are compared too, as the pseudo-file `requests`.
// A setup step is a list of arguments for the setup binary, or an object { args, rm, phase }: the command to run, paths to
// remove from the case's directory, and the server's phase to switch to (before the command).
// A case with "requests" serves until it is stopped (serve, below): the requests are sent and the answers compared.
// In external reference mode, tape cases record THERMITE_TAPE and replay via THERMITE_RUNTIME_TAPE.
// --real instead runs the tape cases directly on both hosts and reports a separate outcome comparison.
// --real --keep saves unmasked commands, journals and fake-cloud snapshots under <scratch>/steps.
import { spawnSync, spawn } from "node:child_process"
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync, cpSync, readdirSync, statSync, openSync, closeSync } from "node:fs"
import { join, dirname, relative, resolve } from "node:path"
import { gzipSync, gunzipSync } from "node:zlib"
import { readLocal, readLocalText } from "../scripts/read-local.mjs"
import { compareOutcomes } from "./outcomes.mjs"
import { example, compareExample } from "./examples.mjs"
import { checkBridge } from "./bridge.mjs"
import { seed as seedCloud, change as changeCloud, urlFor } from "./fakecloud.mjs"

const here = dirname(new URL(import.meta.url).pathname)
const repo = join(here, "../..")
const argv = process.argv.slice(2)
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
const absolute = (p) => (p === undefined ? undefined : resolve(p))
const referenceBin = absolute(flag("--reference") ?? flag("--rust"))
const bloodBin = absolute(flag("--blood")) ?? join(repo, "blood/out/thermite")
const setupBin = referenceBin ?? bloodBin
const only = flag("--only")
const record = argv.includes("--record")
const keep = argv.includes("--keep")
const recovery = argv.includes("--recovery")
const real = argv.includes("--real") || recovery
if (record && !referenceBin) throw new Error("--record needs an explicit reference binary")
const bundle = absolute(flag("--bundle"))
if (argv.includes("--bundle") && (!bundle || Boolean(referenceBin) !== record || real)) {
  throw new Error("use --bundle <dir> with --reference <bin> --record to capture, or alone to replay tapes")
}
if (bundle && (argv.includes("--update-parity") || argv.includes("--write-passing"))) {
  throw new Error("use a live comparison to update parity or passing.txt")
}
if (real && record) throw new Error("--real cannot record tapes")
const allCases = readdirSync(join(here, "cases")).filter((f) => f.endsWith(".json")).sort().flatMap((f) => JSON.parse(readFileSync(join(here, "cases", f), "utf8")))
// --case-list takes exact area/name IDs, one per line; --only can narrow the list further.
// Scenario tapes depend on the original setup state, which was never checked in.
const standalone = !referenceBin && !bundle
if (standalone && (argv.includes("--update-parity") || argv.includes("--write-passing"))) {
  throw new Error("standalone runs cannot rewrite the historical parity tables or passing.txt")
}
let cases = standalone ? allCases.filter(c => !c.name.startsWith("scenario ")) : allCases
if (recovery) {
  if (!standalone || only || argv.includes("--case-list")) throw new Error("--recovery runs the three operations crash cases on Blood")
  cases = allCases.filter(c => c.area === "crash" && /^scenario 10-operations\/[235]-/.test(c.name))
}
if (argv.includes("--case-list")) {
  const ids = new Set(readFileSync(flag("--case-list"), "utf8").split(/\r?\n/).filter(Boolean))
  const known = new Set(cases.map((c) => c.area + "/" + c.name))
  for (const id of ids) if (!known.has(id)) throw new Error("unknown parity case: " + id)
  if (!ids.size || argv.includes("--update-parity") || argv.includes("--write-passing")) throw new Error("use a nonempty case list without rewriting suite totals")
  cases = cases.filter((c) => ids.has(c.area + "/" + c.name))
}
const masks = JSON.parse(readFileSync(join(here, "masks.json"), "utf8")).map(([pattern, to]) => [new RegExp(pattern, "g"), to])
// Only use a fresh directory: a new tape paired with an old project's IDs or state is not a valid reference.
if (bundle && record) mkdirSync(bundle, { mode: 0o700 })
const passing = new Set(existsSync(join(here, "passing.txt")) ? readFileSync(join(here, "passing.txt"), "utf8").split("\n").filter((l) => l && !l.startsWith("#")) : [])
// Scratch on disk (/tmp may be memory): blood/out/tmp, or THERMITE_SCRATCH. The binaries get it as TMPDIR too, so what
// they make for themselves (plugin test's projects) is there, and it goes when the run ends or is stopped.
const scratchRoot = process.env.THERMITE_SCRATCH || join(here, "..", "out", "tmp")
mkdirSync(scratchRoot, { recursive: true })
const scratch = mkdtempSync(join(scratchRoot, "thermite-parity-"))
const env = { ...process.env, CI: "1", NO_COLOR: "1", TMPDIR: scratch }
// The recorded probe takes the "docker present" branch via command -v. Supply only
// that executable name, including on builders without Docker. Never contact a daemon.
if (standalone) {
  writeFileSync(join(scratch, "docker"), "#!/bin/sh\nexit 1\n", { mode: 0o700 })
  env.PATH = scratch + ":" + env.PATH
}
delete env.THERMITE_RUNTIME_TAPE
delete env.THERMITE_TAPE
delete env.XDG_CACHE_HOME
if (keep) console.log("scratch: " + scratch)
process.on("exit", () => {
  cloudChild?.kill()
  if (!keep) rmSync(scratch, { recursive: true, force: true })
})
// A proxy would take the cases' servers (the Rust binary uses one, the Blood binary doesn't).
for (const name of ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy", "HTTP_PROXY", "http_proxy"]) delete env[name]

for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(signal, () => {
    try { cloudChild?.kill() } catch {}
    rmSync(scratch, { recursive: true, force: true })
    process.exit(code)
  })
}

// A command that serves until it is stopped (`thermite plugin fake`): started, its first line of stdout read for the
// address it serves at, each of "requests" sent over a connection of its own in order (raw HTTP, `$ADDRESS` the
// address and `$HOSTPORT` its host and port), what came back kept as the pseudo-file "responses", and then stopped.
// The address is shown as <address>. A command that ends first is compared as it ended.
async function serve(bin, args, cwd, extra, requests) {
  const child = spawn(bin, args, { cwd, env: { ...env, ...(extra ?? {}) }, stdio: ["ignore", "pipe", "pipe"] })
  let stdout = ""
  let stderr = ""
  child.stderr.on("data", (chunk) => (stderr += chunk))
  const ended = new Promise((done) => child.once("close", done))
  child.once("error", (error) => { stderr += error.message })
  const address = await new Promise((found) => {
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      const m = /http:\/\/127\.0\.0\.1:\d+/.exec(stdout)
      if (m && stdout.includes("\n")) found(m[0])
    })
    ended.then(() => found(null))
    const timer = setTimeout(() => { child.kill("SIGKILL"); found(null) }, 60000)
    ended.then(() => clearTimeout(timer))
  })
  const responses = []
  if (address) {
    const { connect } = await import("node:net")
    const hostport = address.slice("http://".length)
    for (const raw of requests) {
      const text = raw.split("$ADDRESS").join(address).split("$HOSTPORT").join(hostport)
      responses.push(await new Promise((answered) => {
        const socket = connect(Number(hostport.split(":")[1]), "127.0.0.1")
        let got = ""
        socket.setEncoding("utf8")
        socket.on("data", (chunk) => (got += chunk))
        socket.on("end", () => answered(got))
        socket.on("error", (e) => answered(got + "<" + e.code + ">"))
        socket.setTimeout(30000, () => { socket.destroy(); answered(got + "<timeout>") })
        socket.write(text)
      }))
    }
    child.kill()
  }
  const code = await ended
  const mask = (text) => (address ? text.split(address).join("<address>").split(address.slice(7)).join("<hostport>") : text)
  return { code: address ? 0 : code ?? -1, stdout: mask(stdout), stderr: mask(stderr), responses: mask(responses.map((r, i) => "--- " + (i + 1) + "\n" + r).join("\n")) }
}

function run(bin, args, cwd, stdin, extra) {
  // A CLI error can exit before reading stdin (secret set without a name). A pipe races
  // that exit with EPIPE. Use a file for the case's input so the actual error is compared.
  let input = "ignore"
  if (stdin !== undefined) {
    const path = join(scratch, "stdin")
    writeFileSync(path, stdin, { mode: 0o600 })
    input = openSync(path, "r")
    rmSync(path)
  }
  let out
  try {
    out = spawnSync(bin, args, { cwd, env: { ...env, ...(extra ?? {}) }, stdio: [input, "pipe", "pipe"], encoding: "utf8", timeout: 300000, maxBuffer: 16 * 1024 * 1024 })
  } finally {
    if (typeof input === "number") closeSync(input)
  }
  if (out.error) throw new Error(`${bin} ${args.join(" ")} in ${cwd}: ${out.error.message}`, { cause: out.error })
  // A process a signal ended (a crash point's SIGKILL) has the signal for its code.
  return { code: out.status ?? out.signal ?? -1, stdout: out.stdout ?? "", stderr: out.stderr ?? "" }
}

// The fake cloud of the scenarios (fakecloud.mjs), served on one port for the whole run, started the first time a
// fixture of a scenario needs it.
let cloudPort
let cloudChild
function cloud() {
  if (cloudPort) return cloudPort
  const portFile = join(scratch, "fake-cloud.port")
  cloudChild = spawn(process.execPath, [join(here, "fakecloud.mjs"), portFile], { stdio: "ignore" })
  for (let i = 0; i < 200 && !existsSync(portFile); i++) spawnSync("sleep", ["0.05"])
  cloudPort = readFileSync(portFile, "utf8").trim()
  return cloudPort
}

// What a command in a project of a scenario runs with, as the scenario runner gives it: the
// fake cloud of the project's own file, the account it logs in to, a short lock lease and the scenario's variables.
function scenarioEnv(made, dir) {
  if (!made?.scenario) return {}
  const scenario = JSON.parse(readFileSync(join(repo, "scenarios", made.scenario, "scenario.json"), "utf8"))
  return { FAKE_ACCOUNT: "111111111111", FAKE_CLOUD_URL: urlFor(cloud(), join(dir, "fake-cloud.json")), THERMITE_LOCK_LEASE_MS: "1500", ...(scenario.env ?? {}), ...(made.env ?? {}) }
}

// What separates the tapes of a case's commands in its golden tape.
const TAPE_NEXT = "#next-command\n"

// The ID of the plan a folder's store saved last.
function latestPlan(dir) {
  let best = { mtime: -1, id: "" }
  const walk = (at) => {
    if (!existsSync(at)) return
    for (const name of readdirSync(at)) {
      const full = join(at, name)
      const st = statSync(full)
      if (st.isDirectory()) walk(full)
      else if (name.endsWith(".json") && st.mtimeMs > best.mtime) best = { mtime: st.mtimeMs, id: name.slice(0, -5).replace("-", ":") }
    }
  }
  walk(join(dir ?? "", ".thermite", "plans"))
  return best.id
}

// A fixture, made once by the setup binary (or an empty directory).
const fixtures = {}
const fixtureMade = {}
function fixture(name) {
  if (name === undefined || name === "empty") return null
  if (fixtures[name]) return fixtures[name]
  const dir = join(bundle ?? scratch, "fixture-" + name)
  const made = JSON.parse(readFileSync(join(here, "fixtures", name + ".json"), "utf8"))
  fixtureMade[name] = made
  // side() copies this starting directory before running any commands, including during capture.
  if (bundle && !record) {
    if (!existsSync(dir)) throw new Error("missing recorded fixture: " + dir)
    fixtures[name] = dir
    return dir
  }
  mkdirSync(dir, { recursive: true })
  // "scenario": a scenario's project as its runner lays it out: its folder without the overlays later steps use, the
  // scenarios' plugins, and its fake cloud seeded.
  if (made.scenario) {
    const folder = join(repo, "scenarios", made.scenario)
    const scenario = JSON.parse(readFileSync(join(folder, "scenario.json"), "utf8"))
    const overlays = (scenario.steps ?? []).filter((s) => s.use).map((s) => join(folder, s.use))
    cpSync(folder, dir, { recursive: true, filter: (src) => !overlays.some((o) => src === o || src.startsWith(o + "/")) })
    cpSync(join(repo, "scenarios", "plugins"), join(dir, "plugins"), { recursive: true })
    seedCloud(join(dir, "fake-cloud.json"), scenario)
  }
  // "copy": folders of the repository copied in, each [from the repository's root, to under the fixture], after a
  // scenario's own files: what a scenario's step overlays.
  for (const [from, to] of made.copy ?? []) cpSync(join(repo, from), join(dir, to), { recursive: true })
  for (const [path, text] of Object.entries(made.files ?? {})) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  for (const step of made.steps ?? []) {
    if (!Array.isArray(step)) { act(name, made, dir, step); continue }
    const at = step[0] === "@" ? join(dir, step[1]) : dir
    const words = step[0] === "@" ? step.slice(2) : step
    const got = run(setupBin, words, at, undefined, { XDG_CACHE_HOME: join(dir, ".cache"), ...scenarioEnv(made, dir) })
    if (got.code !== 0) throw new Error("fixture " + name + ": " + step.join(" ") + ": " + got.stderr + got.stdout)
  }
  fixtures[name] = dir
  return dir
}

// A step of a fixture written as an object: what a scenario's runner does between commands, and its commands.
//   { do: "run", dir, words, env, ok }   a command of the Rust binary in dir; ok: false lets it fail (or be killed);
//                                         "$plan" in words is the plan saved last
//   { do: "deploy", dir, stage, env }      apply until it converges, then once more (the runner's "deploy")
//   { do: "sleep", ms }                    a wait (a scenario's "sleepMs": a dead run's lock expiring)
//   { do: "copy", from, to }               a folder of the repository over one of the fixture (a scenario's "use")
//   { do: "rm", path }                     a file or folder of the fixture removed (a scenario's "remove")
//   { do: "write", path, text }            a file of the fixture written, as someone editing it by hand
//   { do: "cloud", change }                a change to the fixture's fake cloud (a scenario's "cloud")
//   { do: "fill", dir, fill }              tokens in dir/thermite.js replaced by the physical ID of the resource with a key
function act(name, made, dir, step) {
  const env = { XDG_CACHE_HOME: join(dir, ".cache"), ...scenarioEnv(made, dir), ...(step.env ?? {}) }
  if (step.do === "run") {
    const words = step.words.map((w) => (w === "$plan" ? latestPlan(dir) : w))
    const got = run(setupBin, words, join(dir, step.dir ?? "."), undefined, env)
    if (got.code !== 0 && step.ok !== false) throw new Error("fixture " + name + ": " + step.words.join(" ") + " (exit " + got.code + "): " + got.stderr + got.stdout)
  } else if (step.do === "deploy") {
    const apply = () => {
      const got = run(setupBin, ["apply", "--stage", step.stage, "--json"], join(dir, step.dir ?? "."), undefined, env)
      const lines = got.stdout.trim().split("\n")
      try { return JSON.parse(lines[lines.length - 1]) } catch { try { return JSON.parse(got.stdout) } catch { return {} } }
    }
    let last = apply()
    for (let n = 1; last.outcome === "incomplete" && n < 6; n++) last = apply()
    if (last.outcome === "converged") apply()
  } else if (step.do === "sleep") {
    spawnSync("sleep", [String(step.ms / 1000)])
  } else if (step.do === "copy") {
    cpSync(join(repo, step.from), join(dir, step.to), { recursive: true })
  } else if (step.do === "write") {
    mkdirSync(dirname(join(dir, step.path)), { recursive: true })
    writeFileSync(join(dir, step.path), step.text)
  } else if (step.do === "rm") {
    rmSync(join(dir, step.path), { recursive: true, force: true })
  } else if (step.do === "cloud") {
    changeCloud(join(dir, "fake-cloud.json"), step.change)
  } else if (step.do === "fill") {
    const path = join(dir, step.dir ?? ".", "thermite.js")
    const cloudState = JSON.parse(readFileSync(join(dir, "fake-cloud.json"), "utf8"))
    let program = readFileSync(path, "utf8")
    for (const [token, key] of Object.entries(step.fill)) {
      const found = Object.values(cloudState.resources ?? {}).find((d) => JSON.stringify(d.key) === JSON.stringify(key) && d.state === "active")
      if (found) program = program.split(token).join(found.physical)
    }
    writeFileSync(path, program)
  } else throw new Error("fixture " + name + ": a step does " + step.do)
}

// --real: the values the random plugin made in a case's directory, which a run without a tape can't make the same as
// Rust's: every text in the outputs of a row of a random.* type in any state file under .thermite/state (an ID's
// hex and base64url, a string, a password's sealed text and fingerprint), longest first.
function randomValues(dir) {
  const found = new Set()
  const walk = (at) => {
    let names = []
    try { names = readdirSync(at) } catch { return }
    for (const name of names) {
      const path = join(at, name)
      let isDir = false
      try { isDir = statSync(path).isDirectory() } catch { continue }
      if (isDir) { walk(path); continue }
      if (!name.endsWith(".json")) continue
      let state
      try { state = readLocal(dir, relative(dir, path)) } catch { continue }
      for (const row of Object.values(state?.rows ?? {})) {
        if (typeof row?.type !== "string" || !row.type.startsWith("random.")) continue
        const leaves = (v) => {
          if (typeof v === "string") { if (v.length >= 6) found.add(v) }
          else if (v !== null && typeof v === "object") for (const x of Object.values(v)) leaves(x)
        }
        leaves(row.outputs)
      }
    }
  }
  walk(join(dir, ".thermite/state"))
  return [...found].sort((a, b) => b.length - a.length)
}

// Text with each random value as <random>, and, when there was one, a plan's ID (a digest of what holds them) as
// sha256:<plan>.
function unrandom(text, randoms) {
  if (randoms.length === 0) return text
  let out = text
  for (const value of randoms) out = out.split(value).join("<random>")
  return out
    .replace(/("(?:plan|next)": ?")sha256:[0-9a-f]{64}/g, "$1sha256:<plan>")
    .replace(/\bplan sha256:[0-9a-f]{64}/g, "plan sha256:<plan>")
    .replace(/(--plan )sha256:[0-9a-f]{64}/g, "$1sha256:<plan>")
}

// --real: what an apply's outcome says that depends on when its calls ended, which a run without a tape can't make the
// same as Rust's: the order of "applied", "failed" and "blocked" (sorted by key here), and how many passes it took
// ("rounds": <n>).
function untimed(text) {
  return text.split("\n").map((line) => {
    if (!line.startsWith('{"outcome"')) return line
    let o
    try { o = JSON.parse(line) } catch { return line }
    for (const field of ["applied", "failed", "blocked"]) {
      if (Array.isArray(o[field])) o[field].sort((a, b) => String(a?.key).localeCompare(String(b?.key)))
    }
    if (typeof o.rounds === "number") o.rounds = "<n>"
    return JSON.stringify(o)
  }).join("\n")
}

function files(dir, wanted) {
  const out = {}
  for (const want of wanted ?? []) {
    const path = join(dir, want)
    if (!existsSync(path)) { out[want] = null; continue }
    if (statSync(path).isDirectory()) {
      const walk = (at) => {
        for (const name of readdirSync(at).sort()) {
          const full = join(at, name)
          if (statSync(full).isDirectory()) walk(full)
          else out[relative(dir, full)] = readLocalText(dir, relative(dir, full))
        }
      }
      walk(path)
    } else out[want] = readLocalText(dir, want)
  }
  return out
}

function masked(text, dir, base) {
  let out = text.split(dir).join("<dir>")
  if (base) out = out.split(base).join("<server>")
  for (const [re, to] of masks) out = out.replace(re, to)
  return out
}

// A server for a case, started in its own process: its base URL, where it logs and how to stop it.
async function startServer(spec, dir) {
  const specPath = join(dir, ".server-spec.json")
  const log = join(dir, ".server-requests.log")
  const phase = join(dir, ".server-phase")
  writeFileSync(specPath, JSON.stringify(spec))
  writeFileSync(log, "")
  const child = spawn("node", [join(here, "server.mjs"), specPath, log, phase], { stdio: ["ignore", "pipe", "inherit"] })
  const base = await new Promise((resolveBase, reject) => {
    let text = ""
    child.stdout.on("data", (chunk) => {
      text += chunk
      const m = /PORT (\d+)/.exec(text)
      if (m) resolveBase("http://127.0.0.1:" + m[1])
    })
    child.on("exit", () => reject(new Error("the case's server stopped")))
  })
  return { base, log, phase, stop: () => child.kill() }
}

// tape: for the Rust side, where its tape goes; for the Blood side, the tape's text with <dir> for the directory.
async function side(bin, c, label, tape) {
  const dir = join(scratch, c.area + "-" + c.name.replace(/[^a-z0-9]+/gi, "-") + "-" + label)
  const from = fixture(c.fixture)
  if (c.fixture === "plugintest-plugins") {
    // Only copy the plugin being tested, not the entire AWS and Cloudflare suites into every case.
    mkdirSync(join(dir, "plugins"), { recursive: true })
    const folder = c.args[2]
    if (/^plugins\/[a-z]+$/.test(folder)) cpSync(join(from, folder), join(dir, folder), { recursive: true })
  } else if (from) cpSync(from, dir, { recursive: true })
  else mkdirSync(dir, { recursive: true })
  const server = c.server ? await startServer(c.server, dir) : null
  const subst = (text) => (server ? text.split("$SERVER").join(server.base) : text)
  const cloudEnv = { XDG_CACHE_HOME: join(dir, ".cache"), ...scenarioEnv(fixtureMade[c.fixture], dir) }
  let extra = { ...cloudEnv, ...Object.fromEntries(Object.entries(c.env ?? {}).map(([k, v]) => [k, subst(v)])) }
  for (const [path, text] of Object.entries(c.write ?? {})) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), subst(text))
  }
  for (const step of c.setup ?? []) {
    const { args, rm, phase } = Array.isArray(step) ? { args: step } : step
    for (const path of rm ?? []) rmSync(join(dir, path), { recursive: true, force: true })
    if (phase !== undefined && server) writeFileSync(server.phase, String(phase))
    if (args) run(referenceBin ?? bin, args.map(subst), dir, undefined, c.server || c.write ? extra : cloudEnv)
  }
  if (c.phase !== undefined && server) writeFileSync(server.phase, String(c.phase))
  // "and": more commands after the case's, in the same directory, each with a tape of its own; their output follows the
  // first's under a line that names the command. "$plan" in a command is the plan the fixture saved last. An entry of
  // "and" may instead be { sleep: ms } (a wait, as for a dead run's lock to expire) or { cloud: change } (a change to the
  // fake cloud, fakecloud.mjs), made on both sides between two commands.
  // "journal": paths (files or folders) taken after every command, as the pseudo-files "after <n>: <path>": what a
  // command that was killed left on disk, and what the next one made of it.
  // "killed": the first command is killed on purpose (a crash point): its code is compared, its output isn't, as what
  // it printed before it died is the threads' doing.
  const steps = [c.args, ...(c.and ?? [])].map((s) => (Array.isArray(s) ? s.map((a) => (a === "$plan" ? latestPlan(from) : subst(a))) : s))
  const tapes = (tape ?? "").split(TAPE_NEXT)
  const got = { code: undefined, stdout: "", stderr: "", tape: undefined }
  const recorded = []
  const journal = {}
  const observe = () => files(dir, [".thermite/state", ".thermite/plans", "fake-cloud.json"])
  const trace = (real && referenceBin && ["apply", "crash"].includes(c.area)) || (standalone && example(c))
    ? { initial: observe(), records: [], cwd: c.cwd, killed: c.killed }
    : undefined
  let i = -1
  for (const step of steps) {
    if (!Array.isArray(step)) {
      if (step.sleep) spawnSync("sleep", [String(step.sleep / 1000)])
      if (step.cloud) changeCloud(join(dir, "fake-cloud.json"), step.cloud)
      continue
    }
    i += 1
    const args = step
    let env = extra
    const own = tape + (i === 0 ? "" : "-" + i)
    if (c.tape && !real && label === "rust") env = { ...extra, THERMITE_TAPE: own }
    if (c.tape && label === "blood" && !real && !standalone) {
      const file = join(scratch, c.area + "-" + c.name.replace(/[^a-z0-9]+/gi, "-") + "-replay-" + i + ".jsonl")
      writeFileSync(file, (tapes[i] ?? "").split("<dir>").join(dir))
      env = { ...extra, THERMITE_RUNTIME_TAPE: file }
    }
    const one = c.requests && i === 0 ? await serve(bin, args, join(dir, c.cwd ?? "."), env, c.requests) : run(bin, args, join(dir, c.cwd ?? "."), i === 0 ? c.stdin : undefined, env)
    if ((keep && real) || recovery) {
      const snapshot = join(scratch, "steps", c.area + "-" + c.name.replace(/[^a-z0-9]+/gi, "-") + "-" + label, String(i))
      mkdirSync(snapshot, { recursive: true })
      writeFileSync(join(snapshot, "command.json"), JSON.stringify({ args, ...one }))
      for (const path of [".thermite/state", ".thermite/journal", "fake-cloud.json"]) {
        if (existsSync(join(dir, path))) cpSync(join(dir, path), join(snapshot, path), { recursive: true })
      }
    }
    if (trace) trace.records.push({ args, one, after: observe() })
    const head = i === 0 ? "" : "--- " + args.join(" ") + "\n"
    got.code = i === 0 ? one.code : got.code + "," + one.code
    const quiet = i === 0 && c.killed && one.code === "SIGKILL"
    got.stdout += head + (quiet ? "" : one.stdout)
    got.stderr += head + (quiet ? "" : one.stderr)
    if (c.tape && !real && label === "rust") recorded.push(existsSync(own) ? readFileSync(own, "utf8").split(dir).join("<dir>") : "")
    if (one.responses !== undefined) got.responses = one.responses
    for (const [path, text] of Object.entries(files(dir, c.journal))) journal["after " + i + ": " + path] = text
  }
  if (c.tape && !real && label === "rust") got.tape = recorded.join(TAPE_NEXT)
  const base = server?.base
  // Without a tape, what the random plugin makes is new on every run: masked as other values that differ by nature are.
  const randoms = real && !standalone ? randomValues(dir) : []
  const mask = (text) => (real && !standalone ? untimed(unrandom(masked(text, dir, base), randoms)) : masked(text, dir, base))
  const result = { code: got.code, stdout: mask(got.stdout), stderr: mask(got.stderr), files: {} }
  if (standalone && c.fixture === "plugin-load-repo") result.catalogDir = join(dir, ".cache/thermite/catalogs")
  if (got.tape !== undefined) result.tape = got.tape
  if (trace) result.trace = trace
  for (const [path, text] of Object.entries({ ...journal, ...files(dir, c.files) })) result.files[path] = text === null ? null : mask(text)
  if (got.responses !== undefined) result.files.responses = mask(got.responses)
  if (server) {
    result.files.requests = masked(readFileSync(server.log, "utf8"), dir, base)
    server.stop()
  }
  return result
}

// Keep the gate from silently shrinking if a file disappears or cases are renamed.
if (standalone && !recovery && !only && !real && !argv.includes("--case-list")) {
  const ids = new Set(cases.map(c => c.area + "/" + c.name))
  for (const id of passing) {
    if (!id.includes("/scenario ") && !ids.has(id)) throw new Error("missing held case: " + id)
  }
}
const results = []
if (recovery) {
  for (const c of cases) await side(bloodBin, c, "blood")
  const audit = spawnSync(process.execPath, [join(here, "recovery.mjs"), scratch], { stdio: "inherit" })
  process.exit(audit.status ?? 1)
}
for (const c of cases) {
  const id = c.area + "/" + c.name
  if (only && !id.includes(only)) continue
  if (real && !c.tape) continue
  if (standalone && c.area === "bridge") {
    const got = await side(bloodBin, c, "blood")
    try {
      checkBridge(c, fixture(c.fixture), got)
      results.push({ id, area: c.area, same: true })
    } catch (error) {
      results.push({ id, area: c.area, same: false, why: error.message + "\n" + got.stdout })
    }
    continue
  }
  const golden = join(bundle ?? here, "golden", c.area, c.name.replace(/[^a-z0-9]+/gi, "-") + ".json")
  const goldenTape = golden.replace(/\.json$/, ".tape.jsonl.gz")
  let want
  let tape
  if (referenceBin) {
    want = await side(referenceBin, c, "rust", join(scratch, c.area + "-" + c.name.replace(/[^a-z0-9]+/gi, "-") + "-rust.jsonl"))
    tape = want.tape
    delete want.tape
    if (record) {
      mkdirSync(dirname(golden), { recursive: true })
      writeFileSync(golden, JSON.stringify(want, null, 2) + "\n")
      if (c.tape && !real) writeFileSync(goldenTape, gzipSync(tape ?? "", { level: 9 }))
    }
  } else if (existsSync(golden)) {
    want = JSON.parse(readFileSync(golden, "utf8"))
    if (bundle && c.tape && !existsSync(goldenTape)) throw new Error("missing recorded tape: " + goldenTape)
    if (!standalone && c.tape && !real) tape = existsSync(goldenTape) ? gunzipSync(readFileSync(goldenTape)).toString("utf8") : ""
  } else {
    if (bundle) throw new Error("missing recorded result: " + golden)
    results.push({ id, area: c.area, same: false, why: "missing reference golden" })
    continue
  }
  if (record && !existsSync(bloodBin)) { results.push({ id, area: c.area, same: false, why: "recorded" }); continue }
  const got = await side(bloodBin, c, "blood", tape)
  const diffs = []
  if (standalone && example(c)) {
    try { compareExample(c, got, want) } catch (e) { diffs.push(e.message); delete got.trace }
  }
  if (c.killed && !String(got.code).startsWith("SIGKILL,")) diffs.push("first command missed the SIGKILL crash point")
  if (got.code !== want.code) diffs.push("exit " + got.code + ", Rust " + want.code)
  // "unordered": the lines of stdout in any order. The events of an apply's or a destroy's calls that run at once come in
  // the order the Rust host's threads happen to run them, which is not the same twice.
  const lines = (text) => (c.unordered || (real && !standalone) ? text.split("\n").sort().join("\n") : text)
  if (lines(got.stdout) !== lines(want.stdout)) diffs.push("stdout differs")
  if (got.stderr !== want.stderr) diffs.push("stderr differs")
  for (const path of new Set([...Object.keys(want.files), ...Object.keys(got.files)])) {
    if (want.files[path] !== got.files[path]) diffs.push(path + " differs")
  }
  let outcome
  if (want.trace && got.trace) {
    outcome = compareOutcomes(want.trace, got.trace)
    delete want.trace
    delete got.trace
    // Keep checks for other case-specific files and server requests.
    const other = diffs.filter(d => d !== "stdout differs" && !/^(after \d+: )?\.thermite\/state\//.test(d))
    if (other.length) outcome = [outcome, ...other].filter(Boolean).join(", ")
  }
  // Do not retain matching output, journals or tapes while building later fixtures.
  if (!diffs.length) results.push({ id, area: c.area, outcome, same: true })
  else results.push({ id, area: c.area, outcome, same: false, why: diffs.join("; "), got, want })
}

const areas = {}
for (const r of results) {
  areas[r.area] ??= { cases: 0, same: 0 }
  areas[r.area].cases += 1
  if (r.same) areas[r.area].same += 1
}
let failedHeld = 0
for (const r of results) {
  const held = standalone || passing.has(r.id)
  if (!r.same && held) failedHeld += 1
  console.log((r.same ? "same " : held ? "BROKE" : "diff ") + " " + r.id + (r.same ? "" : ": " + r.why))
  if (r.outcome) console.log("  outcome differs: " + r.outcome)
  if (!r.same && r.outcome === "") console.log("  same outcome")
  if (!r.same && r.got && argv.includes("--diff")) {
    // The first lines that differ, of stdout and stderr.
    for (const stream of ["stdout", "stderr"]) {
      // A comparison in any order of lines shows the lines sorted, so that what differs is what is shown.
      const sorted = (text) => (stream === "stdout" && (real || cases.find((c) => c.area + "/" + c.name === r.id)?.unordered) ? text.split("\n").sort() : text.split("\n"))
      const a = sorted(r.want[stream])
      const b = sorted(r.got[stream])
      let shown = 0
      for (let i = 0; i < Math.max(a.length, b.length) && shown < 6; i++) {
        if (a[i] === b[i]) continue
        console.log("  " + stream + " line " + (i + 1) + "\n    rust:  " + (a[i] ?? "<none>").slice(0, 600) + "\n    blood: " + (b[i] ?? "<none>").slice(0, 600))
        shown += 1
      }
    }
  }
  if (!r.same && r.got && argv.includes("--diff")) {
    // The first lines that differ, of each file.
    for (const path of new Set([...Object.keys(r.want.files), ...Object.keys(r.got.files)])) {
      const a = (r.want.files[path] ?? "<none>").split("\n")
      const b = (r.got.files[path] ?? "<none>").split("\n")
      let shown = 0
      for (let i = 0; i < Math.max(a.length, b.length) && shown < 4; i++) {
        if (a[i] === b[i]) continue
        console.log("  " + path + " line " + (i + 1) + "\n    rust:  " + (a[i] ?? "<none>").slice(0, 300) + "\n    blood: " + (b[i] ?? "<none>").slice(0, 300))
        shown += 1
      }
    }
  }
  if (!r.same && (held || argv.includes("--show")) && r.got) {
    console.log("  --- rust stdout\n" + r.want.stdout.slice(0, 2000) + "\n  --- blood stdout\n" + r.got.stdout.slice(0, 2000))
    console.log("  --- rust stderr\n" + r.want.stderr.slice(0, 1000) + "\n  --- blood stderr\n" + r.got.stderr.slice(0, 1000))
  }
}
const total = results.length
const same = results.filter((r) => r.same).length
console.log("\nparity: " + same + "/" + total + " cases the same" + (total ? " (" + Math.floor((100 * same) / total) + "%)" : ""))
for (const [area, n] of Object.entries(areas)) console.log("  " + area + ": " + n.same + "/" + n.cases)

const compared = results.filter(r => r.outcome !== undefined)
if (compared.length) {
  console.log("\noutcomes (independent of strict parity):")
  console.log("  serials checked against local state and backup; plan ids derived from verified content")
  for (const area of [...new Set(compared.map(r => r.area)), "all"]) {
    const rows = compared.filter(r => area === "all" || r.area === area)
    const equal = rows.filter(r => !r.outcome)
    console.log(`  ${area}: ${equal.length}/${rows.length} same; ${equal.filter(r => !r.same).length} strict differences explained; ${rows.filter(r => r.same && r.outcome).length} new differences`)
  }
}

if (argv.includes("--update-parity") && real) {
  const path = join(repo, "blood/PARITY.md")
  const doc = readFileSync(path, "utf8")
  const rows = Object.entries(areas).map(([area, n]) => "| " + area + " | " + n.cases + " | " + n.same + " | " + Math.round((100 * n.same) / n.cases) + "% |")
  const table = "<!-- parity-real:begin -->\n| Area | Cases | Same | Parity |\n|---|---:|---:|---:|\n" + rows.join("\n") + "\n| **all** | **" + total + "** | **" + same + "** | **" + (total ? Math.round((100 * same) / total) : 0) + "%** |\n<!-- parity-real:end -->"
  writeFileSync(path, doc.replace(/<!-- parity-real:begin -->[\s\S]*<!-- parity-real:end -->/, table))
}
if (argv.includes("--update-parity") && !real) {
  const path = join(repo, "blood/PARITY.md")
  const doc = readFileSync(path, "utf8")
  const rows = Object.entries(areas).map(([area, n]) => "| " + area + " | " + n.cases + " | " + n.same + " | " + Math.round((100 * n.same) / n.cases) + "% |")
  const table = "<!-- parity:begin -->\n| Area | Cases | Same | Parity |\n|---|---:|---:|---:|\n" + rows.join("\n") + "\n| **all** | **" + total + "** | **" + same + "** | **" + (total ? Math.round((100 * same) / total) : 0) + "%** |\n<!-- parity:end -->"
  writeFileSync(path, doc.replace(/<!-- parity:begin -->[\s\S]*<!-- parity:end -->/, table))
}
if (argv.includes("--write-passing") && !real) {
  writeFileSync(join(here, "passing.txt"), "# Cases the Blood host answers as the Rust one does: CI fails when one of them stops (parity.mjs).\n" + results.filter((r) => r.same).map((r) => r.id).join("\n") + "\n")
}
process.exit(standalone ? (total && same === total ? 0 : 1) : failedHeld > 0 && !real ? 1 : 0)
