// End-to-end acceptance tests for pure-Blood Wasm `tests/fake.blood` and `tests/<case>.blood`
// (including `.update.blood`) inside `thermite plugin test` with zero `.js` files.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readSync, rmSync, statSync, writeFileSync } from "node:fs"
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
  : join(repoRoot, "target", "tmp-blood-wasm-plugintest")
mkdirSync(scratchBase, { recursive: true })

const sharedCache = process.env.XDG_CACHE_HOME && !process.env.XDG_CACHE_HOME.startsWith("/tmp")
  ? process.env.XDG_CACHE_HOME
  : join(scratchBase, "xdg-cache")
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
    if (statSync(full).isDirectory()) {
      for (const child of walkFiles(full)) out.push(join(name, child))
    } else {
      out.push(name)
    }
  }
  return out
}

function runThermite(cwd, home, args, extraEnv = {}) {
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
    ...extraEnv,
  }
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(binary, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      rejectRun(new Error(`timed out running thermite ${args.join(" ")}\nstdout:\n${stdout}\nstderr:\n${stderr}`))
    }, 240_000)
    child.stdout.on("data", d => { stdout += d })
    child.stderr.on("data", d => { stderr += d })
    child.on("error", err => { clearTimeout(timer); rejectRun(err) })
    child.on("close", code => { clearTimeout(timer); resolveRun({ code, stdout, stderr }) })
  })
}

function stagePureBloodHttpPlugin(root) {
  const dst = join(root, "http")
  mkdirSync(join(dst, "tests"), { recursive: true })
  copyFileSync(join(repoRoot, "plugins/http/manifest.json"), join(dst, "manifest.json"))
  copyFileSync(join(repoRoot, "plugins/http/types.json"), join(dst, "types.json"))
  for (const entry of readdirSync(join(repoRoot, "v4/plugins/http"))) {
    if (entry.endsWith(".blood") && !entry.endsWith("_tests.blood")) {
      copyFileSync(join(repoRoot, "v4/plugins/http", entry), join(dst, entry))
    }
  }
  copyFileSync(join(repoRoot, "plugins/http/tests/test.json"), join(dst, "tests/test.json"))
  copyFileSync(join(repoRoot, "v4/plugins/http/tests/fake.blood"), join(dst, "tests/fake.blood"))

  const makeCase = (events) => `// plugin http "./plugins/http"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let hc = tm.Plan.instance("./plugins/http", tm.json_obj([]))
    let ping = tm.Plan.read(hc, "http.get", tm.json_obj([
        ("url", tm.json_str("http://hooks.thermite.test/ping")),
    ]))?
    let _hook = tm.Plan.declare(hc, "http.Request", "deploys", tm.json_obj([
        ("url", tm.json_str("http://hooks.thermite.test/hooks/deploys")),
        ("method", tm.json_str("PUT")),
        ("json", tm.json_obj([
            ("target", tm.json_str("https://example.com/deploys")),
            ("events", tm.json_list([${events.map(e => `tm.json_str("${e}")`).join(", ")}])),
        ])),
        ("expect", tm.json_obj([("status", tm.json_u64(200u64))])),
        ("destroy", tm.json_obj([
            ("url", tm.json_str("http://hooks.thermite.test/hooks/deploys")),
            ("method", tm.json_str("DELETE")),
            ("expect", tm.json_obj([("status", tm.json_list([tm.json_u64(204u64), tm.json_u64(404u64)]))])),
        ])),
    ]), tm.Options {})
    let pong = match tm.json_get_opt(ping, "json") {
        .Some(j) => tm.json_get_bool(j, "pong") ?? false,
        .None => false,
    }
    if !pong {
        tm.Plan.fail_with("E_PING", "expected pong: true from fake.blood", "check fake.blood")?
    }
    tm.json_obj([("pong", tm.json_bool(pong))])
}
`
  writeFileSync(join(dst, "tests/hooks.blood"), makeCase(["deploy"]))
  writeFileSync(join(dst, "tests/hooks.update.blood"), makeCase(["deploy", "rollback"]))
  return dst
}

test("thermite plugin test runs pure-Blood plugin.blood + fake.blood + .blood/.update.blood case with zero .js files", { skip: !canCompileWasm }, async t => {
  const home = mkdtempSync(join(scratchBase, "bwpt-pure-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const pluginDir = stagePureBloodHttpPlugin(home)

  const jsFiles = walkFiles(pluginDir).filter(f => f.endsWith(".js") || f.endsWith(".ts"))
  assert.deepEqual(jsFiles, [], `expected zero JS/TS files, found: ${jsFiles.join(", ")}`)

  // Run without THERMITE_WASM_DRIVERS set: fake.blood and hooks.blood are chosen because no .js twin exists.
  const res = await runThermite(home, home, ["plugin", "test", pluginDir, "--quick", "--json"])
  assert.equal(res.code, 0, `stdout:\n${res.stdout}\nstderr:\n${res.stderr}`)
  const report = JSON.parse(res.stdout)
  assert.equal(report.plugin, "http")
  assert.equal(report.mode, "fake")
  assert.equal(report.ok, true, JSON.stringify(report, null, 2))
  assert.equal(report.cases.length, 1)
  assert.equal(report.cases[0].case, "hooks")
  assert.equal(report.cases[0].ok, true, JSON.stringify(report.cases[0], null, 2))
  const stepNames = report.cases[0].steps.map(s => s.step)
  assert.ok(stepNames.includes("edit"), `expected update step 'edit' in ${stepNames.join(", ")}`)
  assert.ok(stepNames.includes("apply the update"), `expected 'apply the update' in ${stepNames.join(", ")}`)
  assert.ok(stepNames.includes("destroy"), `expected 'destroy' in ${stepNames.join(", ")}`)
})

test("fake.blood vs fake.js selection respects THERMITE_WASM_DRIVERS", { skip: !canCompileWasm }, async t => {
  const home = mkdtempSync(join(scratchBase, "bwpt-select-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const pluginDir = stagePureBloodHttpPlugin(home)

  // Add a fake.js that always fails with 503 so we can tell which fake answered.
  writeFileSync(
    join(pluginDir, "tests/fake.js"),
    `export function handle(_req, state) { return { status: 503, body: { from: "fake.js" }, state } }\n`,
  )

  // With THERMITE_WASM_DRIVERS=1, fake.blood wins and the case passes.
  const wasmRes = await runThermite(home, home, ["plugin", "test", pluginDir, "--quick", "--json"], {
    THERMITE_WASM_DRIVERS: "1",
  })
  assert.equal(wasmRes.code, 0, `stdout:\n${wasmRes.stdout}\nstderr:\n${wasmRes.stderr}`)
  assert.equal(JSON.parse(wasmRes.stdout).ok, true)

  // With THERMITE_WASM_DRIVERS unset, fake.js remains the default and fails with 503.
  const jsRes = await runThermite(home, home, ["plugin", "test", pluginDir, "--quick", "--json"])
  const jsReport = JSON.parse(jsRes.stdout)
  assert.equal(jsReport.ok, false, "expected fake.js to be selected when THERMITE_WASM_DRIVERS is unset")
})