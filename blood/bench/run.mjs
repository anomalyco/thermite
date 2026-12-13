import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { once } from "node:events"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { cpus, loadavg, release } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { readLocal } from "../scripts/read-local.mjs"
import { call, load, seed as seedCloud } from "../parity/fakecloud.mjs"
import { binary, dirty, hash, manifest, out, profiling, revision, root, sha } from "./build.mjs"

const cases = [
  ["startup", "--version", 0],
  ["small", "plan", 1, "file"],
  ["plan-10", "plan", 10],
  ["plan-100", "plan", 100],
  ["plan-1000", "plan", 1000],
  ["aws-10", "plan", 10, "aws"],
  ["aws", "plan", 100, "aws"],
  ["aws-distinct", "plan", 100, "aws"],
  ["apply-145", "apply", 145],
  ["noop", "apply", 10],
  ["changed", "apply", 10],
  ["refresh", "refresh", 10],
].map(([name, command, count, plugin = "fake"]) => ({ name, command, count, plugin }))

const { values } = parseArgs({ options: {
  blood: { type: "string" }, baseline: { type: "string" },
  "plan-setup": { type: "string", default: "fresh" }, outputs: { type: "string" },
  profile: { type: "boolean" }, delay: { type: "string", default: "0" },
  only: { type: "string" }, runs: { type: "string", default: profiling ? "1" : "7" }, timeout: { type: "string", default: "300" },
} })
const runs = Number(values.runs)
const delay = Number(values.delay)
assert(Number.isSafeInteger(delay) && delay >= 0 && delay <= 60000)
const timeout = Number(values.timeout) * 1000
assert(Number.isSafeInteger(runs) && runs > 0 && Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 2147483647)
const selected = values.only ? values.only.split(",").map(name => {
  const item = cases.find(c => c.name === name)
  assert(item, `unknown workload: ${name}`)
  return item
}) : cases
const setup = values["plan-setup"]
assert(["fresh", "key", "repeat"].includes(setup), "expected --plan-setup fresh|key|repeat")
if (setup !== "fresh") assert(selected.every(c => c.command === "plan"), "select only plans with --only")
const outputs = values.outputs === undefined ? null : Number(values.outputs)
if (outputs !== null) {
  assert(Number.isSafeInteger(outputs) && outputs >= 1 && outputs <= 6, "expected --outputs 1 through 6")
  assert(selected.every(c => c.command === "plan" && c.plugin === "fake"), "select only plan-10, plan-100 or plan-1000")
}
const json = file => JSON.parse(readFileSync(file, "utf8"))
const bins = { blood: values.blood ? resolve(values.blood) : binary }
if (values.baseline) bins.baseline = resolve(values.baseline)
const hosts = Object.keys(bins)
const perHost = fn => Object.fromEntries(hosts.map(host => [host, fn(host)]))
// A supplied binary can come from any revision. Record its identity separately
// from the checkout providing the fixtures, never infer its build from HEAD.
const build = {
  fixtures: revision(),
  blood: values.blood ? { sha256: hash(bins.blood) } : json(manifest),
  paths: bins,
}
if (bins.baseline) build.baseline = { sha256: hash(bins.baseline) }
function verify() {
  assert.equal(revision(), build.fixtures, "checkout changed while benchmarking")
  assert.equal(dirty(), "", "run from a clean checkout")
  if (!values.blood) assert.equal(build.fixtures, build.blood.revision, "rebuild at this revision")
  for (const host of hosts) assert.equal(hash(bins[host]), build[host].sha256, `binary changed: ${host}`)
}
verify()
mkdirSync(out, { recursive: true })

const scratch = mkdtempSync(join(out, "run-"))
const meter = join(scratch, "meter")
const library = join(scratch, "fsync.so")
const profiles = profiling ? mkdtempSync(join(out, "perf-")) : undefined
const project = join(scratch, "bench")
const snapshot = join(scratch, "snapshot")
const cloud = join(project, "cloud.json")
const state = ".thermite/state/_root/dev.json"
const program = join(project, "thermite.js")
const account = "111111111111"
const calls = []
let measured = false
let active = 0, peak = 0, service = 0
const server = createServer(async (req, res) => {
  const started = performance.now()
  peak = Math.max(peak, ++active)
  try {
    let body = ""
    for await (const chunk of req) body += chunk
    assert.equal(req.method, "POST")
    let response
    if (req.url === "/call") {
      const { operation, input, target } = JSON.parse(body)
      assert.equal(target.account, account)
      calls.push([operation, input.physical ?? input.collection, target.region])
      response = call(cloud, operation, input, target).reply
    } else {
      assert.equal(new URLSearchParams(body).get("Action"), "GetCallerIdentity")
      calls.push(["sts"])
      response = { GetCallerIdentityResponse: { GetCallerIdentityResult: {
        Account: account, Arn: `arn:aws:iam::${account}:user/bench`, UserId: "AIDABENCH",
      } } }
    }
    const text = JSON.stringify(response)
    if (measured && delay) await new Promise(resolve => setTimeout(resolve, delay))
    res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(text), connection: "close" })
    res.end(text)
  } catch (error) {
    calls.push(["unexpected", error.message])
    res.writeHead(400).end()
  } finally {
    active--
    service += performance.now() - started
  }
})

async function cli(host, ...args) {
  calls.length = 0
  peak = service = 0
  const url = `http://127.0.0.1:${server.address().port}`
  const env = {
    PATH: "/usr/bin:/bin", HOME: join(scratch, "home"), TMPDIR: scratch, TZ: "UTC", LANG: "C", CI: "1",
    FAKE_ACCOUNT: account, FAKE_CLOUD_URL: url, AWS_ENDPOINT_URL: url, AWS_ENDPOINT_URL_STS: url,
    AWS_ACCESS_KEY_ID: "AKIA0000000000000000", AWS_SECRET_ACCESS_KEY: "x".repeat(40),
    AWS_EC2_METADATA_DISABLED: "true",
  }
  let perf
  let command = [meter, bins[host], ...args]
  const sync = join(scratch, "sync.json")
  if (measured && profiles) {
    rmSync(sync, { force: true })
    // Load the observer into the CLI alone. Keep perf outside the meter.
    command = [meter, "/usr/bin/env", "LD_PRELOAD=" + library, "BENCH_SYNC=" + sync, bins[host], ...args]
    if (host === "blood") {
      perf = join(profiles, args[0] + "-" + performance.now() + ".data")
      command = ["perf", "record", "-q", "-e", "cpu-clock:u", "-F", "397", "--call-graph", "dwarf,32768", "-o", perf, "--", ...command]
    }
  }
  const child = spawn(command[0], command.slice(1), {
    cwd: project, detached: true, env, stdio: ["ignore", "pipe", "pipe", "pipe"],
  })
  const timer = setTimeout(() => {
    try { process.kill(-child.pid, "SIGKILL") } catch (error) { if (error.code !== "ESRCH") throw error }
  }, timeout)
  const output = ["", "", ""]
  child.stdio.slice(1).forEach((pipe, i) => pipe.setEncoding("utf8").on("data", chunk => output[i] += chunk))
  try {
    const [code, signal] = await once(child, "close")
    const [stdout, stderr, data] = output
    if (code !== 0 || stderr.trim()) throw Error(`${host} ${args.join(" ")}: ${signal ?? code} ${stderr.slice(-800)} ${stdout.slice(-1200)}`)
    const sample = JSON.parse(data)
    assert(sample.wall_ms > 0 && sample.peak_rss_kib > 0)
    sample.cpu_ms = sample.user_ms + sample.system_ms
    if (measured && profiles) Object.assign(sample, json(sync), { perf })
    sample.api = { requests: calls.length, peak, service_ms: service }
    return { stdout: stdout.trim(), sample }
  } finally {
    clearTimeout(timer)
  }
}

function source({ name, count, plugin }, version = 1) {
  if (name === "apply-145") return readFileSync(join(root, "blood/bench/scale.js"), "utf8")
  if (plugin === "file") return `const f = thermite.plugin("thermite:file", {})
f.File("r0", { path: "hello.txt", content: "hello" })
return {}`
  // Separate targets avoid racing ten identical credential cache misses
  // on one host against a single cached identity on the other.
  if (name === "refresh") return `for (let i = 0; i < ${count}; i++) {
  const f = thermite.plugin("./fake", { account: "${account}", region: "region-" + i })
  f.ec2.Vpc("r" + i, { cidrBlock: "10.0.0.0/16", tags: { version: "1" } })
}
return {}`
  const aws = plugin === "aws"
  // Logical IDs aren't part of plan()'s input. Vary a prop to require 100
  // different answers from the hook cache, without changing the API traffic.
  const tags = name === "aws-distinct" ? 'index: String(i)' : `version: "${version}"`
  return `const p = thermite.plugin("./${plugin}", { account: "${account}", region: "us-east-1" })
for (let i = 0; i < ${count}; i++) {
  p.${aws ? "s3.Bucket" : "ec2.Vpc"}("r" + i, { ${aws ? "" : 'cidrBlock: "10.0.0.0/16", '}tags: { ${tags} } })
}
return {}`
}

function keys({ name, plugin, count }) {
  if (name === "apply-145") return scaleKeys()
  const type = { aws: "aws.s3.Bucket", file: "file.File", fake: "fake.ec2.Vpc" }[plugin]
  return Array.from({ length: count }, (_, i) => `${type}:r${i}`).sort()
}

function checkApply(stdout, expected, action) {
  const events = stdout.split("\n").map(line => JSON.parse(line))
  const result = events.pop()
  assert.equal(result.outcome, "converged")
  assert.deepEqual(result.diagnostics ?? [], [])
  assert.deepEqual(result.failed, [])
  assert.deepEqual(result.blocked, [])
  assert.equal(events[0].complete, true)
  assert.deepEqual(events[0].summary, { create: 0, update: 0, delete: 0, replace: 0, cuts: 0, [action]: expected.length })
  result.applied.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  assert.deepEqual(result.applied, expected.map(key => ({ key, actions: [action] })))
  assert.deepEqual(events.filter(e => e.event === "done").map(e => e.key).sort(), expected)
  return { events: events.map(e => JSON.stringify(e)).sort(), result }
}

function scaleKeys() {
  const keys = ["fake.ec2.Vpc:main"]
  for (const zone of ["a", "b", "c"]) {
    for (let n = 0; n < 16; n++) {
      for (const type of ["Subnet", "RouteTable", "RouteTableAssociation"]) keys.push(`fake.ec2.${type}:${zone}-${n}`)
    }
  }
  return keys.sort()
}

// The fake allocates IDs in arrival order. Check every edge against the
// actual IDs first, then name those IDs by key when comparing two schedules.
function checkScale(item, after, world) {
  const rows = after.rows
  const docs = Object.values(world.resources)
  assert.equal(after.outputs.subnets, 48)
  assert.deepEqual(Object.keys(rows).sort(), scaleKeys())
  assert.deepEqual(docs.map(d => d.key).sort(), scaleKeys())
  const ids = new Map()
  for (const doc of docs) {
    const row = rows[doc.key]
    assert.equal(row.pending, null)
    assert.equal(doc.version, 1)
    assert.match(doc.id, /^[a-z]+-[a-z0-9]{6}$/)
    assert.equal(row.outputs.id, doc.id)
    assert.equal(row.physical, doc.physical)
    assert.deepEqual(row.inputs, doc.props)
    const name = row.key.split(":")[1]
    if (row.type === "fake.ec2.RouteTableAssociation") {
      assert.equal(row.inputs.routeTableId, rows[`fake.ec2.RouteTable:${name}`].outputs.id)
      assert.equal(row.inputs.subnetId, rows[`fake.ec2.Subnet:${name}`].outputs.id)
    } else if (row.type !== "fake.ec2.Vpc") {
      assert.equal(row.inputs.vpcId, rows["fake.ec2.Vpc:main"].outputs.id)
    }
    ids.set(doc.id, doc.key)
  }
  assert.equal(ids.size, item.count)
  return ids
}

function checkRows(item, version) {
  const { rows } = readLocal(project, state)
  const docs = Object.values(load(cloud).resources)
  assert.deepEqual(Object.keys(rows).sort(), keys(item))
  assert.deepEqual(docs.map(d => d.key).sort(), keys(item))
  for (const doc of docs) {
    const row = rows[doc.key]
    assert.equal(row.pending, null)
    assert.equal(row.outputs.id, doc.id)
    assert.equal(row.physical, doc.physical)
    assert.equal(doc.version, version)
    assert.equal(doc.props.tags.version, String(version))
    assert.deepEqual(row.inputs, doc.props)
  }
}

// The current CLI prepares a single fixture. Restore it before every sample.
async function prepare(item) {
  rmSync(snapshot, { recursive: true, force: true })
  mkdirSync(project)
  if (item.count) {
    if (item.plugin !== "file") {
      const src = item.plugin === "aws" ? "plugins/aws" : "scenarios/plugins/fake"
      cpSync(join(root, src), join(project, item.plugin), { recursive: true })
    }
    if (outputs !== null) {
      // Vary only the number of pending fields. The program reads none of them.
      const path = join(project, "fake/types.json")
      const schema = json(path)
      schema.$defaults.outputs = Object.fromEntries(Array.from({ length: outputs },
        (_, i) => ["k" + i, { type: "string", stable: true }]))
      writeFileSync(path, JSON.stringify(schema, null, 2))
    }
    writeFileSync(program, source(item))
    await cli("blood", "lock")
    const lock = join(project, "thermite.lock")
    writeFileSync(lock, JSON.stringify({ ...json(lock), id: "prj_00000001" }, null, 2))
    await cli("blood", "stage", "new", "dev")
    if (item.command === "plan") {
      const key = join(project, ".thermite/key")
      const plans = join(project, ".thermite/plans")
      if (setup !== "fresh") writeFileSync(key, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" })
      if (setup === "repeat") await cli("blood", "plan", "--stage", "dev", "--json")
      assert.equal(existsSync(key), setup !== "fresh", "unexpected key before sample")
      assert.equal(existsSync(plans), setup === "repeat", "unexpected plan cache before sample")
    }
    if (item.name === "apply-145") {
      seedCloud(cloud, json(join(root, "scenarios/10-operations/3-long-creates-throttling/scenario.json")))
    } else if (item.command !== "plan") {
      const seed = await cli("blood", "apply", "--stage", "dev", "--json")
      checkApply(seed.stdout, keys(item), "create")
      checkRows(item, 1)
      if (item.name === "changed") writeFileSync(program, source(item, 2))
    }
  }
  cpSync(project, snapshot, { recursive: true })
  rmSync(project, { recursive: true })
}

function validate(item, stdout, before, sample) {
  if (!item.count) {
    assert.match(stdout, /^thermite \d+\.\d+\.\d+$/)
    assert.equal(calls.length, 0)
    return stdout
  }
  const expected = keys(item)
  const create = item.name === "apply-145"
  const changed = item.name === "changed" || create
  const after = readLocal(project, state)
  let result
  if (item.command === "plan") {
    result = JSON.parse(stdout)
    assert.deepEqual(result.diagnostics, [])
    assert.equal(result.complete, true)
    assert.deepEqual(result.summary, { create: item.count, update: 0, delete: 0, replace: 0, cuts: 0 })
    assert.deepEqual(result.changes.map(c => c.key).sort(), expected)
    for (const change of result.changes) {
      assert.deepEqual(change.actions, ["create"])
      if (item.plugin === "file") assert.deepEqual(change.props, { path: "hello.txt", content: "hello" })
      else {
        const tags = item.name === "aws-distinct" ? { index: change.id.slice(1) } : { version: "1" }
        assert.deepEqual(change.props.tags, tags)
        if (item.plugin === "fake") assert.equal(change.props.cidrBlock, "10.0.0.0/16")
      }
    }
    assert.deepEqual(after, before)
    const file = join(".thermite/plans/_root/dev", result.plan.replace(":", "-") + ".json")
    assert.deepEqual(readLocal(project, file), { ...result, $reads: {} })
  } else {
    if (item.command === "apply") {
      result = checkApply(stdout, changed ? expected : [], create ? "create" : "update")
      assert(result.result.rounds >= (changed ? 2 : 1))
      sample.rounds = result.result.rounds
      delete result.result.rounds // depends on which concurrent calls complete together
    } else {
      result = JSON.parse(stdout)
      assert.deepEqual(result, { stack: ".", stage: "dev", serial: before.serial, checked: item.count,
        drift: [], failed: [], deferred: [], wrote: false })
    }
    if (!create) checkRows(item, changed ? 2 : 1)
    if (!changed) assert.deepEqual(after, before)
    else {
      assert.equal(after.run.outcome, "converged")
      delete after.run.id // process id and clock
    }
  }
  const wanted = { file: [], fake: item.name === "refresh" ? [] : [["fake:Query", "accounts", "us-east-1"]], aws: [["sts"]] }[item.plugin]
  if (create) wanted.push(["fake:Query", "azs", "us-east-1"])
  for (const row of Object.values(create ? after.rows : before.rows)) {
    const region = row.plugin.target.region
    if (item.name === "refresh") wanted.push(["fake:Query", "accounts", region])
    if (changed || item.name === "refresh") wanted.push(["fake:GetResource", row.physical, region])
    if (changed) wanted.push(["fake:PutResource", row.physical, region])
  }
  assert.deepEqual(calls.sort(), wanted.sort())
  const world = load(cloud)
  world.log.sort((a, b) => a.key.localeCompare(b.key))
  if (item.command === "apply") {
    // One serial per persisted checkpoint, not per resource. Check the
    // on-disk transition before comparing the effects of different schedules.
    assert(Number.isSafeInteger(after.serial))
    assert.equal(result.result.serial, after.serial)
    sample.serial_delta = after.serial - before.serial
    if (changed) {
      assert(sample.serial_delta >= 2, "expected an intent and a completion")
      assert.equal(readLocal(project, state + ".bak").serial, after.serial - 1)
      delete after.serial
      delete result.result.serial
    } else assert.equal(sample.serial_delta, 0)
  }
  const work = { result, after, world, calls: calls.slice() }
  if (!create) return work
  const ids = checkScale(item, after, world)
  return JSON.parse(JSON.stringify(work, (_, value) => ids.get(value) ?? value))
}

function stats(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  const median = (sorted[half] + sorted[sorted.length - 1 - half]) / 2
  return { median, min: sorted[0], max: sorted.at(-1), samples }
}

function summarize(values) {
  const summary = perHost(host => stats(values(host)))
  if (summary.baseline) {
    const ratio = summary.blood.median / summary.baseline.median
    summary.current_over_baseline = ratio
    summary.result = ratio < 1 ? "win" : ratio > 1 ? "loss" : "tie"
  }
  return summary
}

async function benchmark(item) {
  measured = false
  await prepare(item)
  measured = true
  const samples = perHost(() => [])
  const args = item.count ? [item.command, "--stage", "dev", "--json"] : [item.command]
  let reference
  for (let i = 0; i < runs; i++) {
    for (const host of i % 2 ? hosts.toReversed() : hosts) {
      cpSync(snapshot, project, { recursive: true })
      const before = item.count && readLocal(project, state)
      const { stdout, sample } = await cli(host, ...args)
      try {
        const work = validate(item, stdout, before, sample)
        reference ??= work
        assert.deepEqual(work, reference)
      } catch (error) {
        throw Error(`${host} run ${i + 1}: ${error.message}`)
      }
      samples[host].push(sample)
      rmSync(project, { recursive: true })
    }
  }
  if (profiles) return { valid: true, args, work_sha256: sha(JSON.stringify(reference)), samples }
  const metrics = {}
  for (const key of ["wall_ms", "peak_rss_kib", "cpu_ms"]) {
    metrics[key] = summarize(host => samples[host].map(s => s[key]))
  }
  const fields = key => perHost(host => samples[host].map(s => s[key]))
  const rounds = item.command === "apply" ? fields("rounds") : undefined
  const checkpoints = item.command === "apply" ? fields("serial_delta") : undefined
  const api = fields("api")
  return { valid: true, args, work_sha256: sha(JSON.stringify(reference)), rounds, checkpoints, api, metrics }
}

try {
  mkdirSync(join(scratch, "home"))
  execFileSync("cc", ["-O2", join(root, "blood/bench/meter.c"), "-o", meter], { env: { ...process.env, TMPDIR: scratch } })
  if (profiles) execFileSync("cc", ["-shared", "-fPIC", "-O2", join(root, "blood/bench/fsync.c"), "-ldl", "-o", library], { env: { ...process.env, TMPDIR: scratch } })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const report = {
    schema: 3, build, runs, delay_ms: delay, profiles, timeout_ms: timeout, machine: { kernel: release(), cpu: cpus()[0].model, cores: cpus().length,
      load: loadavg(), node: process.version }, binary_bytes: profiles ? undefined : summarize(host => [statSync(bins[host]).size]),
    plan_setup: setup, pending_outputs: outputs, cases: {},
  }
  for (const item of selected) {
    try {
      report.cases[item.name] = { ...item, ...await benchmark(item) }
      console.error(`${item.name}: validated`)
    } catch (error) {
      const reason = error.message.slice(0, 2000)
      report.cases[item.name] = { ...item, valid: false, reason }
      console.error(`${item.name}: invalid: ${reason}`)
      process.exitCode = 1
    } finally {
      rmSync(project, { recursive: true, force: true })
    }
  }
  verify()
  console.log(JSON.stringify(report, null, 2))
} finally {
  server.close()
  rmSync(scratch, { recursive: true, force: true })
}
