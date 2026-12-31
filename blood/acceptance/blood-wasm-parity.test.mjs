// M3 parity acceptance tests for `thermite.blood` stacks and pure-Blood (zero-.js) Wasm plugins
// running through the real `blood/out/thermite` binary.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs"
import http from "node:http"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repoRoot = fileURLToPath(new URL("../..", import.meta.url))
const binary = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))

// Keep build/cache/project artifacts on disk, never in /tmp (tmpfs on romulus).
const scratchBase = process.env.TMPDIR && !process.env.TMPDIR.startsWith("/tmp")
  ? process.env.TMPDIR
  : join(repoRoot, "target", "tmp-blood-wasm-parity-test")
mkdirSync(scratchBase, { recursive: true })

// Share one XDG_CACHE_HOME across tests in this file so compiled Wasm drivers are reused.
const sharedCache = join(scratchBase, "xdg-cache")
mkdirSync(sharedCache, { recursive: true })

function hasTool(name) {
  const r = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" })
  return r.status === 0 && r.stdout.trim().length > 0
}

function hasEmbeddedToolchain(binPath) {
  try {
    const st = statSync(binPath)
    if (st.size < 48) return false
    const fd = openSync(binPath, "r")
    try {
      const buf = Buffer.alloc(8)
      const n = readSync(fd, buf, 0, 8, st.size - 8)
      return n === 8 && buf.toString("ascii") === "TMTB0001"
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}

const hasBundledToolchain = hasEmbeddedToolchain(binary)
  || existsSync(join(dirname(binary), "thermite-toolchain.tar.zst"))
  || existsSync(join(dirname(binary), "thermite-toolchain.tar.gz"))
  || Boolean(process.env.THERMITE_TOOLCHAIN_DIR)
  || Boolean(process.env.THERMITE_TOOLCHAIN_ARCHIVE)
  || Boolean(process.env.THERMITE_TOOLCHAIN_URL)

const canCompileWasm = hasBundledToolchain
  || ((Boolean(process.env.BLOOD_BIN) || hasTool("blood")) && (Boolean(process.env.BLOOD_WASM_LD) || hasTool("wasm-ld")))

function walkFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      for (const child of walkFiles(full)) out.push(join(name, child))
    } else {
      out.push(name)
    }
  }
  return out
}

function makeProject(t, label) {
  const home = mkdtempSync(join(scratchBase, `bwp-${label}-`))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, "app")
  mkdirSync(cwd, { recursive: true })

  // Note: THERMITE_WASM_DRIVERS is intentionally NOT forwarded so pure-Blood plugins
  // are verified with THERMITE_WASM_DRIVERS unset.
  const env = {
    HOME: home,
    XDG_CACHE_HOME: sharedCache,
    TMPDIR: scratchBase,
    PATH: process.env.PATH,
    BLOOD_JOBS: process.env.BLOOD_JOBS || "1",
    BLOOD_THREADS: process.env.BLOOD_THREADS || "2",
    BLOOD_TOOLCHAIN: process.env.BLOOD_TOOLCHAIN || "local",
    CI: "true",
    ...Object.fromEntries(
      [
        "BLOOD_BIN",
        "BLOOD_CC",
        "BLOOD_WASM_LD",
        "BLOOD_DEV_CC",
        "BLOOD_RELEASE_CC",
        "BLOOD_TEST_CC",
        "BLOOD_NO_LTO",
        "BLOOD_NO_VERDICT_CACHE",
        "BLOOD_CACHE_DIR",
        "BB_BIN",
        "BB_REAL_CC",
        "BB_CC_OPT",
        "BB_CC_EXTRA",
        "BB_CC_LOG",
        "BB_CC_WASM_NO_DEBUG",
        "THERMITE_TOOLCHAIN_DIR",
        "THERMITE_TOOLCHAIN_ARCHIVE",
        "THERMITE_TOOLCHAIN_URL",
        "THERMITE_TOOLCHAIN_SHA256",
      ].filter(k => process.env[k]).map(k => [k, process.env[k]]),
    ),
  }

  function run(args, { input = "", expectStatus = 0, timeoutMs = 180_000, extraEnv = {}, dir = cwd } = {}) {
    return new Promise((resolveRun, rejectRun) => {
      const mergedEnv = { ...env, ...extraEnv }
      for (const [k, v] of Object.entries(mergedEnv)) {
        if (v === undefined) delete mergedEnv[k]
      }
      const child = spawn(binary, args, { cwd: dir, env: mergedEnv, stdio: ["pipe", "pipe", "pipe"] })
      let stdout = ""
      let stderr = ""
      const timer = setTimeout(() => {
        child.kill("SIGKILL")
        rejectRun(new Error(`timed out running thermite ${args.join(" ")}\nstdout:\n${stdout}\nstderr:\n${stderr}`))
      }, timeoutMs)
      child.stdout.setEncoding("utf8")
      child.stderr.setEncoding("utf8")
      child.stdout.on("data", chunk => { stdout += chunk })
      child.stderr.on("data", chunk => { stderr += chunk })
      child.on("error", err => { clearTimeout(timer); rejectRun(err) })
      child.on("close", (code, signal) => {
        clearTimeout(timer)
        if (expectStatus !== null && code !== expectStatus) {
          rejectRun(new Error(`thermite ${args.join(" ")} exited ${code} (signal ${signal}), expected ${expectStatus}\nstdout:\n${stdout}\nstderr:\n${stderr}`))
          return
        }
        resolveRun({ code, signal, stdout, stderr })
      })
      if (input.length > 0) child.stdin.write(input)
      child.stdin.end()
    })
  }

  async function runJson(args, opts = {}) {
    const res = await run([...args, "--json"], opts)
    const trimmed = res.stdout.trim()
    try {
      return { ...res, data: JSON.parse(trimmed) }
    } catch {
      const lines = trimmed.split("\n").filter(Boolean)
      const events = lines.map(line => JSON.parse(line))
      return { ...res, events, data: events[events.length - 1] }
    }
  }

  const write = (rel, content) => {
    const full = join(cwd, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }

  return { home, cwd, run, runJson, write }
}

function startLoopback(t, handler) {
  return new Promise((resolveServer, rejectServer) => {
    const server = http.createServer((req, res) => {
      const chunks = []
      req.on("data", c => chunks.push(c))
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8")
        const reply = handler({ method: req.method, url: req.url, headers: req.headers, body })
        res.writeHead(reply.status ?? 200, { "content-type": "application/json" })
        res.end(JSON.stringify(reply.body ?? { ok: true }))
      })
    })
    server.on("error", rejectServer)
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address()
      t.after(() => new Promise(done => server.close(() => done())))
      resolveServer(`http://127.0.0.1:${addr.port}`)
    })
  })
}

const BOX_MANIFEST = JSON.stringify({
  name: "box",
  contract: 1,
  config: {},
  ctx: "local",
}, null, 2) + "\n"

const BOX_TYPES = JSON.stringify({
  "box.Item": {
    props: {
      name: { type: "string", required: true, replace: true },
      value: { type: "string", required: true },
      flag: { type: "boolean" },
      note: { type: "string" },
      failOnce: { type: "boolean" },
      slow: { type: "boolean" },
    },
    outputs: {
      id: { type: "string" },
      enabled: { type: "boolean" },
      maybeNote: { type: "string", nullable: true },
    },
    replace: "create-first",
    errors: [
      { tag: "box.Busy", transient: true },
      "box.Failed",
    ],
    delete: { kind: "delete" },
    recovery: "read-by-identity",
    plan: true,
    stateful: true,
  },
}, null, 2) + "\n"

const BOX_PLUGIN_BLOOD = `namespace box_driver

priv fn live_path(name: str) -> str {
    "live/$name.json"
}

priv fn tried_path(name: str) -> str {
    "live/$name.tried"
}

pub fn plan(input: std.json.Value) -> std.json.Value {
    let props = tm.json_get_opt(input, "props") ?? tm.json_obj([])
    if tm.json_get_str(props, "value") is .Some(v) {
        if v == "forbidden" {
            return tm.json_obj([("refuse", tm.json_obj([
                ("message", tm.json_str("value cannot be forbidden")),
                ("fix", tm.json_str("choose another value")),
            ]))])
        }
    }
    tm.json_obj([])
}

pub fn apply(input: std.json.Value) -> std.json.Value needs { tm.Fs, tm.Clock } fails { tm.DriverError } {
    let props = tm.json_get_opt(input, "props") ?? tm.json_obj([])
    let name = tm.json_get_str(props, "name") ?? "unnamed"
    let value = tm.json_get_str(props, "value") ?? ""
    let enabled = tm.json_get_bool(props, "flag") ?? false
    let note_opt = tm.json_get_str(props, "note")
    let fail_once = tm.json_get_bool(props, "failOnce") ?? false
    let slow = tm.json_get_bool(props, "slow") ?? false

    if slow {
        tm.Clock.sleep_ms(200u64)?
    }
    if fail_once {
        let tp = tried_path(name)
        let st = tm.Fs.stat(tp)?
        if !st.exists {
            tm.Fs.write(tp, tm.json_str("1"), .None)?
            fail tm.DriverError {
                code: "box.Busy",
                tag: "box.Busy",
                message: "transient busy on first attempt",
                transient: true,
            }
        }
    }

    let maybe_note = match note_opt {
        .Some(n) => if n.len > 0 { tm.json_str(n) } else { tm.json_null() },
        .None => tm.json_null(),
    }
    let id = "id-$name"
    let record = tm.json_obj([
        ("name", tm.json_str(name)),
        ("value", tm.json_str(value)),
        ("id", tm.json_str(id)),
        ("enabled", tm.json_bool(enabled)),
        ("maybeNote", maybe_note.clone()),
    ])
    tm.Fs.write(live_path(name), tm.json_str(record.encode()), .None)?
    tm.json_obj([
        ("physical", tm.json_str(name)),
        ("outputs", tm.json_obj([
            ("id", tm.json_str(id)),
            ("enabled", tm.json_bool(enabled)),
            ("maybeNote", maybe_note),
        ])),
    ])
}

pub fn read(input: std.json.Value) -> std.json.Value needs { tm.Fs } fails { tm.DriverError } {
    let physical = match tm.json_get_str(input, "physical") {
        .Some(p) => p,
        .None => match tm.json_get_opt(input, "row") {
            .Some(row) => tm.json_get_str(row, "physical") ?? "",
            .None => "",
        },
    }
    if physical.len == 0 { return tm.json_null() }
    let lp = live_path(physical)
    let st = tm.Fs.stat(lp)?
    if !st.exists { return tm.json_null() }
    let text = tm.Fs.read(lp)?
    let rec: std.json.Value = try { std.json.Value.parse(text)? } catch {
        _ => fail tm.DriverError.typed("box.Failed", "corrupt live json"),
    }
    let name = tm.json_get_str(rec, "name") ?? physical.clone()
    let value = tm.json_get_str(rec, "value") ?? ""
    let id = tm.json_get_str(rec, "id") ?? "id-$name"
    let enabled = tm.json_get_bool(rec, "enabled") ?? false
    let maybe_note = tm.json_get_opt(rec, "maybeNote") ?? tm.json_null()
    tm.json_obj([
        ("physical", tm.json_str(physical)),
        ("props", tm.json_obj([
            ("name", tm.json_str(name)),
            ("value", tm.json_str(value)),
        ])),
        ("outputs", tm.json_obj([
            ("id", tm.json_str(id)),
            ("enabled", tm.json_bool(enabled)),
            ("maybeNote", maybe_note),
        ])),
    ])
}

pub fn destroy(input: std.json.Value) -> std.json.Value needs { tm.Fs } fails { tm.DriverError } {
    let physical = match tm.json_get_str(input, "physical") {
        .Some(p) => p,
        .None => match tm.json_get_opt(input, "row") {
            .Some(row) => tm.json_get_str(row, "physical") ?? "",
            .None => "",
        },
    }
    if physical.len > 0 {
        let lp = live_path(physical)
        let st = tm.Fs.stat(lp)?
        if st.exists {
            tm.Fs.remove(lp)?
        }
    }
    tm.json_null()
}

pub fn handle(req: std.json.Value) -> std.json.Value needs { tm.Fs, tm.Clock } fails { tm.DriverError } {
    let fn_name = tm.json_get_str(req, "fn") ?? ""
    let input = tm.json_get_opt(req, "input") ?? tm.json_obj([])
    if fn_name == "manifest" {
        return tm.json_obj([("caps", tm.json_list([tm.json_str("fs"), tm.json_str("clock")]))])
    }
    if fn_name == "plan" { return plan(input) }
    if fn_name == "apply" { return apply(input)? }
    if fn_name == "read" { return read(input)? }
    if fn_name == "destroy" { return destroy(input)? }
    fail tm.DriverError.new("unknown_fn", "box driver has no function '$fn_name'")
}
`

function writeBoxPlugin(dir) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "manifest.json"), BOX_MANIFEST)
  writeFileSync(join(dir, "types.json"), BOX_TYPES)
  writeFileSync(join(dir, "plugin.blood"), BOX_PLUGIN_BLOOD)
  const files = walkFiles(dir).sort()
  assert.deepEqual(files, ["manifest.json", "plugin.blood", "types.json"])
  return dir
}

function diagCodes(data) {
  return (data?.diagnostics ?? []).map(d => d.code)
}

test("pure-Blood local plugin with zero .js files works across full CLI lifecycle (THERMITE_WASM_DRIVERS unset)", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "pure-plugin")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  writeBoxPlugin(join(p.cwd, "plugins", "box"))

  p.write("thermite.blood", `// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let item = box.item(b, "alpha", box.ItemProps {
        name: tm.Ref"alpha",
        value: tm.Ref"v1",
    })
    tm.json_obj([("id", item.id.to_wire())])
}
`)

  const noWasmEnv = { THERMITE_WASM_DRIVERS: undefined }

  await p.runJson(["lock"], { extraEnv: noWasmEnv })
  const schema = await p.runJson(["schema"], { extraEnv: noWasmEnv })
  assert.ok(JSON.stringify(schema.data).includes("box.Item"), `schema missing box.Item: ${schema.stdout}`)

  const schemaOne = await p.runJson(["schema", "box.Item"], { extraEnv: noWasmEnv })
  assert.ok(JSON.stringify(schemaOne.data).includes("maybeNote"), `schema box.Item missing maybeNote: ${schemaOne.stdout}`)

  const check = await p.runJson(["check"], { extraEnv: noWasmEnv })
  assert.equal(check.data.ok, true, JSON.stringify(check.data))

  const plan1 = await p.runJson(["plan", "--stage", "dev"], { extraEnv: noWasmEnv })
  assert.equal(plan1.data.complete, true)
  assert.deepEqual(plan1.data.diagnostics, [])
  assert.equal(plan1.data.changes.length, 1)
  assert.equal(plan1.data.changes[0].key, "box.Item:alpha")

  const apply1 = await p.runJson(["apply", "--stage", "dev", "--yes"], { extraEnv: noWasmEnv })
  assert.equal(apply1.data.outcome, "converged", JSON.stringify(apply1.data))
  const liveFile = join(p.cwd, "live", "alpha.json")
  assert.equal(JSON.parse(readFileSync(liveFile, "utf8")).value, "v1")

  // Drift the live file and verify `thermite refresh` invokes the pure-Blood `read` hook.
  writeFileSync(liveFile, JSON.stringify({ name: "alpha", value: "drifted", id: "id-alpha", enabled: false, maybeNote: null }))
  const refresh = await p.runJson(["refresh", "--stage", "dev", "--write"], { extraEnv: noWasmEnv })
  assert.ok(JSON.stringify(refresh.data).includes("drifted"), JSON.stringify(refresh.data))

  const planDrift = await p.runJson(["plan", "--stage", "dev"], { extraEnv: noWasmEnv })
  assert.equal(planDrift.data.changes.length, 1, JSON.stringify(planDrift.data.changes))
  assert.deepEqual(planDrift.data.changes[0].actions, ["update"])

  // Verify pure-Blood `plan()` hook refusal works without `plan.js`.
  p.write("thermite.blood", `// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let _item = box.item(b, "alpha", box.ItemProps {
        name: tm.Ref"alpha",
        value: tm.Ref"forbidden",
    })
    tm.json_obj([])
}
`)
  const refused = await p.runJson(["plan", "--stage", "dev"], { expectStatus: 1, extraEnv: noWasmEnv })
  assert.ok(diagCodes(refused.data).includes("E_PLUGIN_REFUSED"), JSON.stringify(refused.data))

  // Destroy removes the live file.
  const destroy = await p.runJson(["destroy", "--stage", "dev", "--yes"], { extraEnv: noWasmEnv })
  assert.equal(destroy.data.outcome, "converged", JSON.stringify(destroy.data))
  assert.equal(existsSync(liveFile), false)

  // Confirm zero .js files anywhere in the project.
  const jsFiles = walkFiles(p.cwd).filter(f => f.endsWith(".js"))
  assert.deepEqual(jsFiles, [])
})

test("cross-stack outputs: plain + secret, E_STACK_GONE, missing key, E_HAS_CONSUMERS, E_PLAN_STALE", { skip: !canCompileWasm }, async t => {
  const received = []
  const baseUrl = await startLoopback(t, req => {
    received.push(req)
    return { status: 200, body: { ok: true } }
  })

  const p = makeProject(t, "xstack")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  const dirA = join(p.cwd, "a")
  const dirB = join(p.cwd, "b")
  const secretPlain = "xstack_secret_token_778899"

  const writeA = greeting => p.write("a/thermite.blood", `// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let tok = tm.secret("tok")
    let _marker = file.file(f, "marker", file.FileArgs {
        path: tm.Ref"marker.txt",
        content: .Plain("${greeting}\\n"),
    })
    tm.json_obj([
        ("greeting", tm.json_str("${greeting}")),
        ("token", tok.to_wire()),
    ])
}
`)

  const writeB = tag => p.write("b/thermite.blood", `// plugin file "thermite:file"
// plugin http "thermite:http"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let outs = tm.Plan.stack_outputs("../a", "dev")
    let greeting = tm.json_get_str(outs, "greeting") ?? "MISSING"
    let missing_absent = tm.json_get_opt(outs, "does_not_exist") is .None
    let missing_label = if missing_absent { "absent" } else { "present" }
    let tok_raw = tm.json_get_opt(outs, "token") ?? tm.json_null()
    let tok = tm.Secret.from_wire(tok_raw)

    let f = file.new()
    let _out = file.file(f, "seen", file.FileArgs {
        path: tm.Ref"seen.txt",
        content: .Plain("${tag}:$greeting:$missing_label\\n"),
    })
    let hc = http.new(http.Config {})
    let _req = http.request(hc, "notify", http.RequestArgs {
        url: .Plain("${baseUrl}/xstack"),
        method: .Some(.Post),
        headers: [("X-Token", .Secret(tok))],
    })
    tm.json_obj([])
}
`)

  writeA("hello-v1")
  writeB("r1")

  await p.runJson(["lock"])
  await p.runJson(["stage", "new", "dev"], { dir: dirA })
  await p.runJson(["stage", "new", "dev"], { dir: dirB })

  // Before Stack A is deployed, Stack B fails with E_STACK_GONE.
  const gone = await p.runJson(["plan", "--stage", "dev"], { dir: dirB, expectStatus: 1 })
  assert.ok(diagCodes(gone.data).includes("E_STACK_GONE"), JSON.stringify(gone.data))

  // Deploy Stack A with a secret output.
  await p.run(["secret", "set", "tok", "--stage", "dev"], { dir: dirA, input: secretPlain })
  const applyA = await p.runJson(["apply", "--stage", "dev", "--yes"], { dir: dirA })
  assert.equal(applyA.data.outcome, "converged", JSON.stringify(applyA.data))
  assert.ok(!applyA.stdout.includes(secretPlain), "Stack A apply leaked secret")

  // Plan & apply Stack B reading Stack A's plain and secret outputs.
  const planB = await p.runJson(["plan", "--stage", "dev"], { dir: dirB })
  assert.deepEqual(planB.data.diagnostics, [], JSON.stringify(planB.data.diagnostics))
  assert.equal(planB.data.complete, true)
  assert.ok(!planB.stdout.includes(secretPlain), "Stack B plan leaked secret")

  const applyB = await p.runJson(["apply", "--stage", "dev", "--yes"], { dir: dirB })
  assert.equal(applyB.data.outcome, "converged", JSON.stringify(applyB.data))
  assert.ok(!applyB.stdout.includes(secretPlain), "Stack B apply leaked secret")

  assert.equal(readFileSync(join(dirB, "seen.txt"), "utf8"), "r1:hello-v1:absent\n")
  assert.equal(received.length, 1)
  assert.equal(received[0].headers["x-token"], secretPlain)

  // Ensure no plaintext secret leaked anywhere under .thermite/.
  for (const rel of walkFiles(join(p.cwd, ".thermite"))) {
    const raw = readFileSync(join(p.cwd, ".thermite", rel), "utf8")
    assert.ok(!raw.includes(secretPlain), `.thermite/${rel} leaked secret`)
  }

  // Destroying Stack A while Stack B consumes its outputs fails with E_HAS_CONSUMERS.
  const blocked = await p.runJson(["destroy", "--stage", "dev", "--yes"], { dir: dirA, expectStatus: 1 })
  assert.ok(diagCodes(blocked.data).includes("E_HAS_CONSUMERS"), JSON.stringify(blocked.data))

  // Stale-plan detection: save a plan for Stack B, then update Stack A's output, then apply the old plan.
  writeB("r2")
  const savedB = await p.runJson(["plan", "--stage", "dev"], { dir: dirB })
  assert.ok(savedB.data.plan, `expected saved plan id: ${JSON.stringify(savedB.data)}`)

  writeA("hello-v2")
  const applyA2 = await p.runJson(["apply", "--stage", "dev", "--yes"], { dir: dirA })
  assert.equal(applyA2.data.outcome, "converged", JSON.stringify(applyA2.data))

  const stale = await p.runJson(["apply", "--stage", "dev", "--plan", savedB.data.plan], { dir: dirB, expectStatus: 1 })
  assert.ok(diagCodes(stale.data).includes("E_PLAN_STALE"), JSON.stringify(stale.data))

  // Destroying consumer B first unblocks destroying producer A.
  const destroyB = await p.runJson(["destroy", "--stage", "dev", "--yes"], { dir: dirB })
  assert.equal(destroyB.data.outcome, "converged", JSON.stringify(destroyB.data))
  const destroyA = await p.runJson(["destroy", "--stage", "dev", "--yes"], { dir: dirA })
  assert.equal(destroyA.data.outcome, "converged", JSON.stringify(destroyA.data))
})

test("resource Options (depends_on, protect, retain, renamed_from, adopt, retry_attempts, timeouts) and component_renamed", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "options")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))
  writeBoxPlugin(join(p.cwd, "plugins", "box"))

  // Pre-create a file to adopt.
  p.write("out/existing.txt", "pre-existing\n")

  p.write("thermite.blood", `// plugin file "thermite:file"
// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let b = box.new(box.Config {})

    let first = file.file(f, "first", file.FileArgs {
        path: tm.Ref"out/first.txt",
        content: .Plain("first\\n"),
        options: tm.Options { protect: true },
    })
    let _second = file.file(f, "second", file.FileArgs {
        path: tm.Ref"out/second.txt",
        content: .Plain("second\\n"),
        options: tm.Options { depends_on: [first.resource_id], retain: true },
    })
    let _moved = file.file(f, "old_name", file.FileArgs {
        path: tm.Ref"out/moved.txt",
        content: .Plain("moved\\n"),
    })
    let _adopted = file.file(f, "adopted", file.FileArgs {
        path: tm.Ref"out/existing.txt",
        content: .Plain("pre-existing\\n"),
        options: tm.Options { adopt: .Some("out/existing.txt") },
    })
    tm.component("oldc") {
        let _inner = file.file(f, "inner", file.FileArgs {
            path: tm.Ref"out/comp.txt",
            content: .Plain("comp\\n"),
        })
        .Ok(())
    }
    let _flaky = box.item(b, "flaky", box.ItemProps {
        name: tm.Ref"flaky",
        value: tm.Ref"ok",
        fail_once: .Some(tm.Ref.lit(true)),
        options: tm.Options {
            retry_attempts: .Some(3u64),
            timeout_create: .Some("30s"),
            timeout_update: .Some("30s"),
            timeout_delete: .Some("30s"),
        },
    })
    tm.json_obj([])
}
`)

  await p.runJson(["lock"])

  const plan1 = await p.runJson(["plan", "--stage", "dev"])
  assert.deepEqual(plan1.data.diagnostics, [], JSON.stringify(plan1.data.diagnostics))
  const byKey = new Map(plan1.data.changes.map(c => [c.key, c]))
  assert.deepEqual(byKey.get("file.File:adopted").actions, ["adopt"])
  assert.ok(byKey.get("file.File:second"), "expected file.File:second in plan")

  const apply1 = await p.runJson(["apply", "--stage", "dev", "--yes"])
  assert.equal(apply1.data.outcome, "converged", JSON.stringify(apply1.data))
  assert.equal(existsSync(join(p.cwd, "live", "flaky.tried")), true, "flaky should have failed once and retried")
  assert.equal(existsSync(join(p.cwd, "live", "flaky.json")), true, "flaky should have succeeded on retry")

  // `protect: true` blocks destroy with E_PROTECTED.
  const protDestroy = await p.runJson(["destroy", "--stage", "dev", "--yes"], { expectStatus: 1 })
  assert.ok(diagCodes(protDestroy.data).includes("E_PROTECTED"), JSON.stringify(protDestroy.data))

  // Rename `old_name` -> `new_name` via `renamed_from`, rename component `oldc` -> `newc` via
  // `tm.component_renamed`, and clear `protect` on `first`.
  p.write("thermite.blood", `// plugin file "thermite:file"
// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let b = box.new(box.Config {})

    let first = file.file(f, "first", file.FileArgs {
        path: tm.Ref"out/first.txt",
        content: .Plain("first\\n"),
    })
    let _second = file.file(f, "second", file.FileArgs {
        path: tm.Ref"out/second.txt",
        content: .Plain("second\\n"),
        options: tm.Options { depends_on: [first.resource_id], retain: true },
    })
    let _moved = file.file(f, "new_name", file.FileArgs {
        path: tm.Ref"out/moved.txt",
        content: .Plain("moved\\n"),
        options: tm.Options { renamed_from: .Some("file.File:old_name") },
    })
    let _adopted = file.file(f, "adopted", file.FileArgs {
        path: tm.Ref"out/existing.txt",
        content: .Plain("pre-existing\\n"),
        options: tm.Options { adopt: .Some("out/existing.txt") },
    })
    tm.component_renamed("newc", "oldc") {
        let _inner = file.file(f, "inner", file.FileArgs {
            path: tm.Ref"out/comp.txt",
            content: .Plain("comp\\n"),
        })
        .Ok(())
    }
    let _flaky = box.item(b, "flaky", box.ItemProps {
        name: tm.Ref"flaky",
        value: tm.Ref"ok",
        fail_once: .Some(tm.Ref.lit(true)),
        options: tm.Options {
            retry_attempts: .Some(3u64),
            timeout_create: .Some("30s"),
            timeout_update: .Some("30s"),
            timeout_delete: .Some("30s"),
        },
    })
    tm.json_obj([])
}
`)

  const plan2 = await p.runJson(["plan", "--stage", "dev"])
  assert.deepEqual(plan2.data.diagnostics, [], JSON.stringify(plan2.data.diagnostics))
  for (const c of plan2.data.changes) {
    assert.ok(!c.actions.includes("create"), `unexpected create on ${c.key}: ${JSON.stringify(c)}`)
    assert.ok(!c.actions.includes("delete"), `unexpected delete on ${c.key}: ${JSON.stringify(c)}`)
    assert.ok(!c.actions.includes("replace"), `unexpected replace on ${c.key}: ${JSON.stringify(c)}`)
  }
  const byKey2 = new Map(plan2.data.changes.map(c => [c.key, c]))
  assert.deepEqual(byKey2.get("file.File:new_name")?.actions, ["rename"], JSON.stringify(plan2.data.changes))
  assert.deepEqual(byKey2.get("file.File:newc/inner")?.actions, ["rename"], JSON.stringify(plan2.data.changes))

  const apply2 = await p.runJson(["apply", "--stage", "dev", "--yes"])
  assert.equal(apply2.data.outcome, "converged", JSON.stringify(apply2.data))

  // Destroy now succeeds; `retain: true` leaves `out/second.txt` on disk while removing `out/first.txt`.
  const destroy = await p.runJson(["destroy", "--stage", "dev", "--yes"])
  assert.equal(destroy.data.outcome, "converged", JSON.stringify(destroy.data))
  assert.equal(existsSync(join(p.cwd, "out", "first.txt")), false)
  assert.equal(existsSync(join(p.cwd, "out", "second.txt")), true, "retained file should remain on disk")

  // Invalid `timeout_create` duration is rejected with E_OPTION (proves translation to `timeouts.create`).
  p.write("thermite.blood", `// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let _bad = box.item(b, "bad", box.ItemProps {
        name: tm.Ref"bad",
        value: tm.Ref"x",
        options: tm.Options { timeout_create: .Some("not-a-duration") },
    })
    tm.json_obj([])
}
`)
  const badTimeout = await p.runJson(["plan", "--stage", "dev"], { expectStatus: 1 })
  assert.ok(diagCodes(badTimeout.data).includes("E_OPTION"), JSON.stringify(badTimeout.data))
  assert.ok(JSON.stringify(badTimeout.data.diagnostics).includes("timeouts.create"), JSON.stringify(badTimeout.data.diagnostics))

  // `timeout_create` enforced when driver exceeds the deadline.
  p.write("thermite.blood", `// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let _slow = box.item(b, "slow", box.ItemProps {
        name: tm.Ref"slow",
        value: tm.Ref"x",
        slow: .Some(tm.Ref.lit(true)),
        options: tm.Options { timeout_create: .Some("30ms") },
    })
    tm.json_obj([])
}
`)
  const timedOut = await p.runJson(["apply", "--stage", "dev", "--yes"], { expectStatus: null })
  assert.notEqual(timedOut.code, 0, `expected timeout failure: ${timedOut.stdout}`)
  assert.ok(timedOut.stdout.includes("E_TIMEOUT"), `expected E_TIMEOUT in stdout: ${timedOut.stdout}`)
})

test("boolean cut previews (1, 2, 3 bools + Ref<Option<T>>.is_some) and E_CUT_SWALLOWED", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "bool-cuts")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))
  writeBoxPlugin(join(p.cwd, "plugins", "box"))

  // 1 bool -> 2 previews, and apply continues seamlessly through the matching preview.
  p.write("thermite.blood", `// plugin box "./plugins/box"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let f = file.new()
    let gate = box.item(b, "gate", box.ItemProps {
        name: tm.Ref"gate",
        value: tm.Ref"v",
        flag: .Some(tm.Ref.lit(true)),
    })
    if gate.enabled.get()? {
        let _t = file.file(f, "when_true", file.FileArgs {
            path: tm.Ref"out/true.txt",
            content: .Plain("yes\\n"),
        })
    } else {
        let _f = file.file(f, "when_false", file.FileArgs {
            path: tm.Ref"out/false.txt",
            content: .Plain("no\\n"),
        })
    }
    tm.json_obj([])
}
`)
  await p.runJson(["lock"])

  const plan1 = await p.runJson(["plan", "--stage", "dev"])
  assert.deepEqual(plan1.data.diagnostics, [], JSON.stringify(plan1.data.diagnostics))
  assert.equal(plan1.data.complete, false)
  assert.equal(plan1.data.cuts.length, 1)
  assert.equal(plan1.data.cuts[0].kind, "boolean", JSON.stringify(plan1.data.cuts))
  assert.equal(plan1.data.cuts[0].previews.length, 2, JSON.stringify(plan1.data.cuts))

  const apply1 = await p.runJson(["apply", "--stage", "dev", "--plan", plan1.data.plan])
  assert.equal(apply1.data.outcome, "converged", JSON.stringify(apply1.data))
  assert.equal(readFileSync(join(p.cwd, "out", "true.txt"), "utf8"), "yes\n")
  assert.equal(existsSync(join(p.cwd, "out", "false.txt")), false)

  // Ref<Option<str>>.is_some()? on a pending nullable output -> 2 previews, apply takes false branch when null.
  await p.runJson(["stage", "new", "opt"])
  p.write("thermite.blood", `// plugin box "./plugins/box"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let f = file.new()
    let item = box.item(b, "opt", box.ItemProps {
        name: tm.Ref"opt",
        value: tm.Ref"v",
    })
    if item.maybe_note.is_some()? {
        let _s = file.file(f, "has_note", file.FileArgs {
            path: tm.Ref"out/has_note.txt",
            content: .Plain("some\\n"),
        })
    } else {
        let _n = file.file(f, "no_note", file.FileArgs {
            path: tm.Ref"out/no_note.txt",
            content: .Plain("none\\n"),
        })
    }
    tm.json_obj([])
}
`)
  const planOpt = await p.runJson(["plan", "--stage", "opt"])
  assert.deepEqual(planOpt.data.diagnostics, [], JSON.stringify(planOpt.data.diagnostics))
  assert.equal(planOpt.data.cuts[0].kind, "boolean", JSON.stringify(planOpt.data.cuts))
  assert.equal(planOpt.data.cuts[0].previews.length, 2, JSON.stringify(planOpt.data.cuts))

  const applyOpt = await p.runJson(["apply", "--stage", "opt", "--plan", planOpt.data.plan])
  assert.equal(applyOpt.data.outcome, "converged", JSON.stringify(applyOpt.data))
  assert.equal(readFileSync(join(p.cwd, "out", "no_note.txt"), "utf8"), "none\n")
  assert.equal(existsSync(join(p.cwd, "out", "has_note.txt")), false)

  // 2 bools -> 4 previews.
  await p.runJson(["stage", "new", "two"])
  p.write("thermite.blood", `// plugin box "./plugins/box"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let f = file.new()
    let g1 = box.item(b, "g1", box.ItemProps { name: tm.Ref"g1", value: tm.Ref"v" })
    let g2 = box.item(b, "g2", box.ItemProps { name: tm.Ref"g2", value: tm.Ref"v" })
    let a = g1.enabled.get()?
    let c = g2.enabled.get()?
    let label = if a && c { "tt" } else if a { "tf" } else if c { "ft" } else { "ff" }
    let _o = file.file(f, "branch", file.FileArgs {
        path: tm.Ref"out/$label.txt",
        content: .Plain("$label\\n"),
    })
    tm.json_obj([])
}
`)
  const plan2 = await p.runJson(["plan", "--stage", "two"])
  assert.deepEqual(plan2.data.diagnostics, [], JSON.stringify(plan2.data.diagnostics))
  assert.equal(plan2.data.cuts[0].kind, "boolean", JSON.stringify(plan2.data.cuts))
  assert.equal(plan2.data.cuts[0].previews.length, 4, JSON.stringify(plan2.data.cuts))

  // 3 bools (>4 combinations) -> plain cut, 0 previews.
  await p.runJson(["stage", "new", "three"])
  p.write("thermite.blood", `// plugin box "./plugins/box"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let g1 = box.item(b, "g1", box.ItemProps { name: tm.Ref"g1", value: tm.Ref"v" })
    let g2 = box.item(b, "g2", box.ItemProps { name: tm.Ref"g2", value: tm.Ref"v" })
    let g3 = box.item(b, "g3", box.ItemProps { name: tm.Ref"g3", value: tm.Ref"v" })
    let _a = g1.enabled.get()?
    let _c = g2.enabled.get()?
    let _d = g3.enabled.get()?
    tm.json_obj([])
}
`)
  const plan3 = await p.runJson(["plan", "--stage", "three"])
  assert.deepEqual(plan3.data.diagnostics, [], JSON.stringify(plan3.data.diagnostics))
  assert.equal(plan3.data.cuts[0].kind, "plain", JSON.stringify(plan3.data.cuts))
  assert.equal(plan3.data.cuts[0].previews.length, 0, JSON.stringify(plan3.data.cuts))

  // Swallowing a tm.Cut outside tm.component and then calling declare -> E_CUT_SWALLOWED.
  await p.runJson(["stage", "new", "swallow"])
  p.write("thermite.blood", `// plugin box "./plugins/box"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let f = file.new()
    let g = box.item(b, "g", box.ItemProps { name: tm.Ref"g", value: tm.Ref"v" })
    let _ = try { g.id.get()? } catch { tm.Cut { .. } => "ignored" }
    let _after = file.file(f, "after", file.FileArgs {
        path: tm.Ref"out/after.txt",
        content: .Plain("should-not-run\\n"),
    })
    tm.json_obj([])
}
`)
  const swallowed1 = await p.runJson(["plan", "--stage", "swallow"], { expectStatus: 1 })
  assert.ok(diagCodes(swallowed1.data).includes("E_CUT_SWALLOWED"), JSON.stringify(swallowed1.data))

  // Swallowing a tm.Cut outside tm.component and returning OK -> E_CUT_SWALLOWED.
  p.write("thermite.blood", `// plugin box "./plugins/box"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let b = box.new(box.Config {})
    let g = box.item(b, "g", box.ItemProps { name: tm.Ref"g", value: tm.Ref"v" })
    let _ = try { g.id.get()? } catch { tm.Cut { .. } => "ignored" }
    tm.json_obj([])
}
`)
  const swallowed2 = await p.runJson(["plan", "--stage", "swallow"], { expectStatus: 1 })
  assert.ok(diagCodes(swallowed2.data).includes("E_CUT_SWALLOWED"), JSON.stringify(swallowed2.data))
})

test("multi-file thermite.blood stack stages siblings and subdirs, skips *_tests.blood and nested stacks/plugins", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "multifile")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  // `// plugin` directives live in `thermite.blood`; sibling/subdir `.blood` files share the package.
  p.write("thermite.blood", `// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let msg = format_banner(net_label())
    let _out = file.file(f, "banner", file.FileArgs {
        path: tm.Ref"out/banner.txt",
        content: .Plain(msg),
    })
    tm.json_obj([])
}
`)
  p.write("helpers.blood", `namespace stack

fn format_banner(label: str) -> str {
    "v1:$label\\n"
}
`)
  p.write("sub/net.blood", `namespace stack

fn net_label() -> str {
    "from-subdir"
}
`)
  // Excluded files: invalid syntax or conflicting `pub fn plan()` would fail compilation if staged.
  p.write("helpers_tests.blood", `this is intentionally invalid syntax and must be excluded\n`)
  p.write("nested/thermite.blood", `namespace stack
pub fn plan() -> std.json.Value { tm.json_obj([]) }
`)
  p.write("plugins/ignored/manifest.json", `{"name":"ignored","contract":1,"config":{},"ctx":"local"}\n`)
  p.write("plugins/ignored/plugin.blood", `this is intentionally invalid syntax and must be excluded\n`)

  await p.runJson(["lock"])
  const check = await p.runJson(["check"])
  assert.equal(check.data.ok, true, JSON.stringify(check.data))

  const plan1 = await p.runJson(["plan", "--stage", "dev"])
  assert.deepEqual(plan1.data.diagnostics, [], JSON.stringify(plan1.data.diagnostics))
  assert.equal(plan1.data.changes.length, 1)

  const apply1 = await p.runJson(["apply", "--stage", "dev", "--plan", plan1.data.plan])
  assert.equal(apply1.data.outcome, "converged", JSON.stringify(apply1.data))
  assert.equal(readFileSync(join(p.cwd, "out", "banner.txt"), "utf8"), "v1:from-subdir\n")

  // Editing a sibling `.blood` file invalidates a saved plan (included in source digest).
  p.write("helpers.blood", `namespace stack

fn format_banner(label: str) -> str {
    "v2:$label\\n"
}
`)
  const plan2 = await p.runJson(["plan", "--stage", "dev"])
  p.write("helpers.blood", `namespace stack

fn format_banner(label: str) -> str {
    "v3:$label\\n"
}
`)
  const stale = await p.runJson(["apply", "--stage", "dev", "--plan", plan2.data.plan], { expectStatus: 1 })
  assert.ok(diagCodes(stale.data).includes("E_PLAN_STALE"), JSON.stringify(stale.data))
})

test("OP_READ / tm.Wait with thermite:file: get_file, find_file, E_NOT_FOUND, and pending-arg read", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "reads")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  p.write("input/hello.txt", "hello-read")

  p.write("thermite.blood", `// plugin file "thermite:file"
// plugin random "thermite:random"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let got = file.get_file(f, "input/hello.txt")?
    let found = match file.find_file(f, "input/hello.txt")? {
        .Some(d) => d.content,
        .None => "NONE",
    }
    let missing = match file.find_file(f, "input/missing.txt")? {
        .Some(d) => d.content,
        .None => "NONE",
    }
    let _out = file.file(f, "summary", file.FileArgs {
        path: tm.Ref"out/summary.txt",
        content: .Plain("\${got.content}|$found|$missing\\n"),
    })
    tm.json_obj([])
}
`)
  await p.runJson(["lock"])

  const plan1 = await p.runJson(["plan", "--stage", "dev"])
  assert.deepEqual(plan1.data.diagnostics, [], JSON.stringify(plan1.data.diagnostics))
  assert.equal(plan1.data.complete, true)

  const apply1 = await p.runJson(["apply", "--stage", "dev", "--yes"])
  assert.equal(apply1.data.outcome, "converged", JSON.stringify(apply1.data))
  assert.equal(readFileSync(join(p.cwd, "out", "summary.txt"), "utf8"), "hello-read|hello-read|NONE\n")

  // `get_file` on a missing file produces E_NOT_FOUND.
  p.write("thermite.blood", `// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let _got = file.get_file(f, "input/does-not-exist.txt")?
    tm.json_obj([])
}
`)
  const notFound = await p.runJson(["plan", "--stage", "dev"], { expectStatus: 1 })
  assert.ok(diagCodes(notFound.data).includes("E_NOT_FOUND"), JSON.stringify(notFound.data))

  // A read whose argument is a pending Ref produces a plain cut naming the producer.
  await p.runJson(["stage", "new", "pending"])
  p.write("thermite.blood", `// plugin file "thermite:file"
// plugin random "thermite:random"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let f = file.new()
    let r = random.new()
    let gen = random.id(r, "id", random.IdArgs { byte_length: 4u64 })
    let _raw = tm.Plan.read(f.instance, "file.getFile", tm.json_obj([("path", gen.hex.to_wire())]))?
    tm.json_obj([])
}
`)
  const pendingPlan = await p.runJson(["plan", "--stage", "pending"])
  assert.deepEqual(pendingPlan.data.diagnostics, [], JSON.stringify(pendingPlan.data.diagnostics))
  assert.equal(pendingPlan.data.complete, false)
  assert.equal(pendingPlan.data.cuts.length, 1)
  assert.equal(pendingPlan.data.cuts[0].kind, "plain")
  assert.ok(pendingPlan.data.cuts[0].producers.includes("random.Id:id"), JSON.stringify(pendingPlan.data.cuts))
})