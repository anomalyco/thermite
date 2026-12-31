// End-to-end acceptance tests for Thermite v4 `thermite.blood` stacks and Blood Wasm plugin drivers
// running through the real `blood/out/thermite` binary.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs"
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
  : join(repoRoot, "target", "tmp-blood-wasm-test")
mkdirSync(scratchBase, { recursive: true })

// Share one XDG_CACHE_HOME across tests in this file so compiled built-in Wasm drivers are reused.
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
  const home = mkdtempSync(join(scratchBase, `bw-${label}-`))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, "app")
  mkdirSync(cwd, { recursive: true })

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

  function run(args, { input = "", expectStatus = 0, timeoutMs = 180_000, extraEnv = {} } = {}) {
    return new Promise((resolveRun, rejectRun) => {
      const child = spawn(binary, args, { cwd, env: { ...env, ...extraEnv }, stdio: ["pipe", "pipe", "pipe"] })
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
      // apply/destroy --json stream newline-delimited JSON events ending with the summary object.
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

test("thermite.blood random + file lifecycle with clean repo and cached wasm", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "lifecycle")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  p.write("thermite.blood", `// plugin random "thermite:random"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let stage = tm.Plan.stage()
    let r = random.new()
    let f = file.new()
    let gen = random.id(r, "id", random.IdArgs { byte_length: 4u64 })
    let hello = file.file(f, "hello", file.FileArgs {
        path: tm.Ref"out/$stage/hello.txt",
        content: .Ref(tm.Ref"hello from $stage, \${gen.hex}\\n"),
    })
    tm.json_obj([
        ("path", hello.path.to_wire()),
        ("id", gen.hex.to_wire()),
    ])
}
`)

  await p.runJson(["lock"])
  const lock = JSON.parse(readFileSync(join(p.cwd, "thermite.lock"), "utf8"))
  assert.ok(lock.plugins["thermite:random"], "thermite:random pinned in thermite.lock")
  assert.ok(lock.plugins["thermite:file"], "thermite:file pinned in thermite.lock")

  const plan1 = await p.runJson(["plan", "--stage", "dev"])
  assert.equal(plan1.data.complete, true)
  assert.equal(plan1.data.diagnostics.length, 0, JSON.stringify(plan1.data.diagnostics))
  assert.equal(plan1.data.changes.length, 2)

  const apply1 = await p.runJson(["apply", "--stage", "dev", "--yes"])
  assert.equal(apply1.data.outcome, "converged", JSON.stringify(apply1.data))

  const helloPath = join(p.cwd, "out", "dev", "hello.txt")
  assert.ok(existsSync(helloPath), "hello.txt should exist after apply")
  const content = readFileSync(helloPath, "utf8")
  const m = /^hello from dev, ([0-9a-f]{8})\n$/.exec(content)
  assert.ok(m, `unexpected hello.txt content: ${JSON.stringify(content)}`)

  // Second plan must be a 0-change no-op.
  const plan2 = await p.runJson(["plan", "--stage", "dev"])
  assert.equal(plan2.data.complete, true)
  assert.equal(plan2.data.changes.length, 0, JSON.stringify(plan2.data.changes))

  // Verify NO package.blood, package.lock, workspace.blood, or .wasm was created in the project dir.
  const allFiles = walkFiles(p.cwd)
  for (const rel of allFiles) {
    assert.ok(!rel.endsWith("package.blood"), `unexpected ${rel} in project dir`)
    assert.ok(!rel.endsWith("package.lock"), `unexpected ${rel} in project dir`)
    assert.ok(!rel.endsWith("workspace.blood"), `unexpected ${rel} in project dir`)
    assert.ok(!rel.endsWith(".wasm"), `unexpected ${rel} in project dir`)
  }
  // Verify compiled .wasm artifacts live in XDG_CACHE_HOME/thermite/wasm/.
  const wasmDir = join(sharedCache, "thermite", "wasm")
  assert.ok(existsSync(wasmDir) && readdirSync(wasmDir).some(f => f.endsWith(".wasm")), "expected cached .wasm in XDG_CACHE_HOME/thermite/wasm")

  // Destroy removes the file.
  const destroy = await p.runJson(["destroy", "--stage", "dev", "--yes"])
  assert.equal(destroy.data.outcome, "converged", JSON.stringify(destroy.data))
  assert.equal(existsSync(helloPath), false, "hello.txt should be removed after destroy")
})

test("thermite.blood secret flow with SecretText + to_base64 + thermite:http never leaks plaintext", { skip: !canCompileWasm }, async t => {
  const received = []
  const baseUrl = await startLoopback(t, req => {
    received.push(req)
    return { status: 200, body: { ok: true } }
  })

  const p = makeProject(t, "secret")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  const secretPlain = "sk_live_super_secret_987654321"
  const secretB64 = Buffer.from(secretPlain, "utf8").toString("base64")

  p.write("thermite.blood", `// plugin http "thermite:http"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let api_key = tm.secret("api_key")
    let api_key_b64 = api_key.to_base64()
    let auth = tm.SecretText"Bearer $api_key"
    let hc = http.new(http.Config {})
    let _req = http.request(hc, "ping", http.RequestArgs {
        url: .Plain("${baseUrl}/hook"),
        method: .Some(.Post),
        headers: [
            ("Authorization", .SecretText(auth)),
            ("X-Key-B64", .Secret(api_key_b64)),
        ],
        json: .Some(tm.json_obj([
            ("token", api_key.to_wire()),
            ("tokenB64", api_key_b64.to_wire()),
        ])),
    })
    tm.json_obj([])
}
`)

  await p.runJson(["lock"])
  await p.run(["secret", "set", "api_key", "--stage", "dev"], { input: secretPlain })

  const plan = await p.runJson(["plan", "--stage", "dev"])
  assert.equal(plan.data.diagnostics.length, 0, JSON.stringify(plan.data.diagnostics))
  assert.equal(plan.data.changes.length, 1)
  assert.ok(!plan.stdout.includes(secretPlain), "plan JSON must not contain plaintext secret")
  assert.ok(!plan.stdout.includes(secretB64), "plan JSON must not contain base64 secret")

  const apply = await p.runJson(["apply", "--stage", "dev", "--yes"])
  assert.equal(apply.data.outcome, "converged", JSON.stringify(apply.data))
  assert.ok(!apply.stdout.includes(secretPlain), "apply JSON must not contain plaintext secret")
  assert.ok(!apply.stdout.includes(secretB64), "apply JSON must not contain base64 secret")

  assert.equal(received.length, 1)
  assert.equal(received[0].headers.authorization, `Bearer ${secretPlain}`)
  assert.equal(received[0].headers["x-key-b64"], secretB64)
  assert.deepEqual(JSON.parse(received[0].body), { token: secretPlain, tokenB64: secretB64 })

  // Verify no file under .thermite/ (state, plans, secrets) contains plaintext or base64 secret.
  const dotThermite = join(p.cwd, ".thermite")
  for (const rel of walkFiles(dotThermite)) {
    const raw = readFileSync(join(dotThermite, rel), "utf8")
    assert.ok(!raw.includes(secretPlain), `.thermite/${rel} leaked plaintext secret`)
    assert.ok(!raw.includes(secretB64), `.thermite/${rel} leaked base64 secret`)
  }
})

test("thermite.blood scoped component cut plans sibling, first apply is incomplete, second converges", { skip: !canCompileWasm }, async t => {
  const p = makeProject(t, "scoped-cut")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  p.write("thermite.blood", `// plugin random "thermite:random"
// plugin file "thermite:file"
namespace stack

pub fn plan() -> std.json.Value needs { tm.Plan, tm.Secrets } fails { tm.Cut, tm.Wait, tm.PlanError } {
    let r = random.new()
    let f = file.new()
    let gen = random.id(r, "id", random.IdArgs { byte_length: 4u64 })

    tm.component("sub") {
        try {
            let hex: str = gen.hex.get()?
            let _inner = file.file(f, "inner", file.FileArgs {
                path: tm.Ref"out/inner.txt",
                content: .Plain("inner:$hex\\n"),
            })
            .Ok(())
        } catch {
            tm.Cut { id, why } => .Err(tm.Cut { id, why }),
        }
    }

    let _sibling = file.file(f, "sibling", file.FileArgs {
        path: tm.Ref"out/sibling.txt",
        content: .Plain("sibling-ok\\n"),
    })

    tm.json_obj([])
}
`)

  await p.runJson(["lock"])

  const plan1 = await p.runJson(["plan", "--stage", "dev"])
  assert.equal(plan1.data.diagnostics.length, 0, JSON.stringify(plan1.data.diagnostics))
  assert.equal(plan1.data.complete, false, "plan #1 should be incomplete due to scoped component cut")
  const keys1 = plan1.data.changes.map(c => c.key).sort()
  assert.deepEqual(keys1, ["file.File:sibling", "random.Id:id"])

  // First apply creates random.Id and sibling file.File, then returns incomplete (exit code 3).
  const apply1 = await p.runJson(["apply", "--stage", "dev", "--yes"], { expectStatus: 3 })
  assert.equal(apply1.data.outcome, "incomplete", JSON.stringify(apply1.data))
  assert.equal(readFileSync(join(p.cwd, "out", "sibling.txt"), "utf8"), "sibling-ok\n")
  assert.equal(existsSync(join(p.cwd, "out", "inner.txt")), false, "inner.txt should not exist after first apply")

  // Second apply converges and creates the inner file.File.
  const apply2 = await p.runJson(["apply", "--stage", "dev", "--yes"])
  assert.equal(apply2.data.outcome, "converged", JSON.stringify(apply2.data))
  const inner = readFileSync(join(p.cwd, "out", "inner.txt"), "utf8")
  assert.match(inner, /^inner:[0-9a-f]{8}\n$/)
})

function stageBloodCloudPlugin(destRoot, name) {
  const dst = join(destRoot, name)
  mkdirSync(dst, { recursive: true })
  copyFileSync(join(repoRoot, "plugins", name, "manifest.json"), join(dst, "manifest.json"))
  const typesFile = join(repoRoot, "plugins", name, "types.json")
  const typesDir = join(repoRoot, "plugins", name, "types")
  if (existsSync(typesFile)) {
    copyFileSync(typesFile, join(dst, "types.json"))
  } else if (existsSync(typesDir)) {
    cpSync(typesDir, join(dst, "types"), { recursive: true })
  }
  const v4Dir = join(repoRoot, "v4", "plugins", name)
  for (const entry of readdirSync(v4Dir)) {
    if (entry.endsWith(".blood") && !entry.endsWith("_tests.blood")) {
      copyFileSync(join(v4Dir, entry), join(dst, entry))
    }
  }
  assert.equal(existsSync(join(dst, "driver.js")), false)
  assert.equal(existsSync(join(dst, "plan.js")), false)
  assert.equal(existsSync(join(dst, "lib")), false)
  return dst
}

function assertCleanProjectDir(cwd) {
  assert.equal(existsSync(join(cwd, ".thermite/packs")), false, "unexpected .thermite/packs in project dir")
  assert.equal(existsSync(join(cwd, ".thermite/catalogs")), false, "unexpected .thermite/catalogs in project dir")
  assert.equal(existsSync(join(cwd, ".thermite/objects")), false, "unexpected .thermite/objects in project dir")
  for (const rel of walkFiles(cwd)) {
    assert.ok(!rel.endsWith(".wasm"), `unexpected ${rel} in project dir`)
    assert.ok(!rel.endsWith("package.blood"), `unexpected ${rel} in project dir`)
    assert.ok(!rel.endsWith("package.lock"), `unexpected ${rel} in project dir`)
    assert.ok(!rel.endsWith("workspace.blood"), `unexpected ${rel} in project dir`)
  }
}

test("v4/examples/shop and thorn-cache plan via real CLI with pure Blood Wasm aws + cloudflare drivers", { skip: !canCompileWasm }, async t => {
  const accountId = "15d29c8639fd3733b1b5486a2acfd968"
  const zoneId = "0123456789abcdef0123456789abcdef"
  const fakeSecret = "fw_storefront_ultra_secret_token_424242"
  const seen = []

  const baseUrl = await startLoopback(t, req => {
    seen.push({ method: req.method, url: req.url, target: req.headers["x-amz-target"] || "" })
    const target = String(req.headers["x-amz-target"] || "")
    // AWS STS GetCallerIdentity (awsQuery JSON)
    if (req.method === "POST" && req.body.includes("Action=GetCallerIdentity")) {
      return {
        status: 200,
        body: {
          GetCallerIdentityResponse: {
            GetCallerIdentityResult: {
              Account: "123456789012",
              Arn: "arn:aws:iam::123456789012:user/thermite-test",
              UserId: "AIDATEST1234567890",
            },
          },
        },
      }
    }
    // AWS Secrets Manager GetSecretValue (awsJson1_1)
    if (req.method === "POST" && target.endsWith("GetSecretValue")) {
      return {
        status: 200,
        body: {
          ARN: "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/production/STOREFRONT_TOKEN-AbCdEf",
          Name: "shop/production/STOREFRONT_TOKEN",
          VersionId: "00000000-0000-0000-0000-000000000001",
          SecretString: fakeSecret,
          VersionStages: ["AWSCURRENT"],
        },
      }
    }
    // Cloudflare API
    const path = req.url.split("?")[0]
    if (req.method === "GET" && path === "/accounts") {
      return {
        status: 200,
        body: {
          success: true,
          errors: [],
          messages: [],
          result: [{ id: accountId, name: "anomaly" }],
          result_info: { page: 1, per_page: 20, count: 1, total_count: 1, total_pages: 1 },
        },
      }
    }
    if (req.method === "GET" && path === "/user") {
      return { status: 403, body: { success: false, errors: [{ code: 9109, message: "not a user token" }] } }
    }
    if (req.method === "GET" && path === "/user/tokens/verify") {
      return { status: 200, body: { success: true, errors: [], messages: [], result: { id: "tok-test-1", status: "active" } } }
    }
    if (req.method === "GET" && path === "/zones") {
      return {
        status: 200,
        body: {
          success: true,
          errors: [],
          messages: [],
          result: [{
            id: zoneId,
            name: "anoma.ly",
            status: "active",
            type: "full",
            paused: false,
            name_servers: ["ns1.example.com", "ns2.example.com"],
            account: { id: accountId, name: "anomaly" },
          }],
          result_info: { page: 1, per_page: 20, count: 1, total_count: 1, total_pages: 1 },
        },
      }
    }
    if (req.method === "GET" && path === `/accounts/${accountId}/workers/scripts/thorn-cache-builder/settings`) {
      return {
        status: 200,
        body: {
          success: true,
          errors: [],
          messages: [],
          result: {
            bindings: [],
            compatibility_date: "2026-01-01",
            compatibility_flags: [],
            logpush: false,
            usage_model: "standard",
          },
        },
      }
    }
    if (req.method === "GET" && path === `/accounts/${accountId}/r2/buckets/thorn-global-cache-v1`) {
      return {
        status: 200,
        body: {
          success: true,
          errors: [],
          messages: [],
          result: {
            name: "thorn-global-cache-v1",
            location: "ENAM",
            storage_class: "Standard",
            creation_date: "2026-01-01T00:00:00Z",
          },
        },
      }
    }
    if (req.method === "GET" && path === `/accounts/${accountId}/workers/scripts/thorn-global-cache/settings`) {
      return {
        status: 200,
        body: {
          success: true,
          errors: [],
          messages: [],
          result: {
            bindings: [],
            compatibility_date: "2026-01-01",
            compatibility_flags: [],
            logpush: false,
            usage_model: "standard",
          },
        },
      }
    }
    if (req.method === "GET" && path === `/accounts/${accountId}/workers/scripts/thorn-global-cache`) {
      return { status: 200, body: { success: true, errors: [], messages: [], result: { id: "thorn-global-cache", etag: "etag-1" } } }
    }
    if (req.method === "GET" && path === `/accounts/${accountId}/workers/scripts/thorn-global-cache/schedules`) {
      return { status: 200, body: { success: true, errors: [], messages: [], result: { schedules: [] } } }
    }
    return { status: 404, body: { success: false, errors: [{ code: 10007, message: `unhandled ${req.method} ${req.url}` }] } }
  })

  // Stage pure Blood Wasm aws + cloudflare plugins outside the project directory (no driver.js / plan.js).
  const stagedRoot = mkdtempSync(join(scratchBase, "bw-cloud-plugins-"))
  t.after(() => rmSync(stagedRoot, { recursive: true, force: true }))
  const awsDir = stageBloodCloudPlugin(stagedRoot, "aws")
  const cfDir = stageBloodCloudPlugin(stagedRoot, "cloudflare")

  const cloudEnv = {
    AWS_ACCESS_KEY_ID: "AKIATEST123456789012",
    AWS_SECRET_ACCESS_KEY: "test-secret-access-key-not-real",
    AWS_REGION: "us-east-1",
    AWS_ENDPOINT_URL: baseUrl,
    CLOUDFLARE_API_TOKEN: "cf-test-token-not-real",
    CLOUDFLARE_BASE_URL: baseUrl,
    // Ensure CliWasmCompiler strips BLOOD_CPU when compiling wasm32-unknown-unknown.
    BLOOD_CPU: "native",
  }

  // --- shop ---
  const shop = makeProject(t, "shop")
  await shop.runJson(["init"])
  rmSync(join(shop.cwd, "thermite.js"))
  const shopSrc = readFileSync(join(repoRoot, "v4", "examples", "shop", "thermite.blood"), "utf8")
  shop.write("thermite.blood", `// plugin aws "${awsDir}"\n// plugin cloudflare "${cfDir}"\n${shopSrc}`)
  shop.write("worker/index.js", "export default { fetch() { return new Response('ok') } }\n")

  await shop.runJson(["stage", "new", "production"])
  await shop.runJson(["lock"], { extraEnv: cloudEnv, timeoutMs: 300_000 })
  const shopPlan = await shop.runJson(["plan", "--stage", "production"], { extraEnv: cloudEnv, timeoutMs: 300_000 })
  assert.equal(shopPlan.data.diagnostics.length, 0, JSON.stringify(shopPlan.data.diagnostics))
  assert.equal(shopPlan.data.complete, true, JSON.stringify(shopPlan.data))
  const shopKeys = shopPlan.data.changes.map(c => c.key).sort()
  assert.deepEqual(shopKeys, [
    "cloudflare.workers.Route:shop",
    "cloudflare.workers.Route:shop-pages",
    "cloudflare.workers.Script:shop",
    "cloudflare.workers.Subdomain:shop",
  ])

  // Fake SecretString must never appear in plan stdout/stderr or anywhere on disk in the project.
  assert.ok(!shopPlan.stdout.includes(fakeSecret), "shop plan stdout leaked SecretString")
  assert.ok(!shopPlan.stderr.includes(fakeSecret), "shop plan stderr leaked SecretString")
  for (const rel of walkFiles(shop.cwd)) {
    const raw = readFileSync(join(shop.cwd, rel), "utf8")
    assert.ok(!raw.includes(fakeSecret), `shop project file ${rel} leaked SecretString`)
  }
  assertCleanProjectDir(shop.cwd)

  // --- thorn-cache ---
  const thorn = makeProject(t, "thorn-cache")
  await thorn.runJson(["init"])
  rmSync(join(thorn.cwd, "thermite.js"))
  const thornSrc = readFileSync(join(repoRoot, "v4", "examples", "thorn-cache", "thermite.blood"), "utf8")
  thorn.write("thermite.blood", `// plugin cloudflare "${cfDir}"\n${thornSrc}`)
  thorn.write("worker.mjs", "export default { fetch() { return new Response('cache') } }\n")

  await thorn.runJson(["stage", "new", "production"])
  await thorn.runJson(["lock"], { extraEnv: cloudEnv, timeoutMs: 300_000 })
  const thornPlan = await thorn.runJson(["plan", "--stage", "production"], { extraEnv: cloudEnv, timeoutMs: 300_000 })
  assert.equal(thornPlan.data.diagnostics.length, 0, JSON.stringify({ diagnostics: thornPlan.data.diagnostics, seen }))
  assert.equal(thornPlan.data.complete, true, JSON.stringify(thornPlan.data))
  const thornKeys = thornPlan.data.changes.map(c => c.key).sort()
  assert.deepEqual(thornKeys, [
    "cloudflare.r2.Bucket:artifacts",
    "cloudflare.workers.Route:public",
    "cloudflare.workers.Script:cache",
  ])
  assertCleanProjectDir(thorn.cwd)
})
