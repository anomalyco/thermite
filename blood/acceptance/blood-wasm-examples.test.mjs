// End-to-end acceptance tests for the ported M4 real-stack examples under `v4/examples/`:
// `inferno-hello`, `mesh`, and `inferno` (plus `thermite check` on `shop` and `thorn-cache`).
//
// Runs strictly offline against loopback HTTP fakes and minimal pure-Blood Wasm stub drivers
// paired with the sanitized `manifest.json` + `types.json` schemas of the 4 custom plugins
// (`inferno`, `pki`, `ssh`, `vultr`) in `blood/acceptance/fixtures/example-plugins/`.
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
const fixturesRoot = join(repoRoot, "blood", "acceptance", "fixtures", "example-plugins")

// Keep build/cache/project artifacts on disk, never in /tmp (tmpfs on romulus).
const scratchBase = process.env.TMPDIR && !process.env.TMPDIR.startsWith("/tmp")
  ? process.env.TMPDIR
  : join(repoRoot, "target", "tmp-blood-wasm-examples-test")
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

function makeProject(t, label) {
  const home = mkdtempSync(join(scratchBase, `bwe-${label}-`))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const cwd = join(home, "repo")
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

  function run(args, { input = "", expectStatus = 0, timeoutMs = 300_000, extraEnv = {}, dir = cwd } = {}) {
    return new Promise((resolveRun, rejectRun) => {
      const child = spawn(binary, args, { cwd: dir, env: { ...env, ...extraEnv }, stdio: ["pipe", "pipe", "pipe"] })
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
  return dst
}

function stageStubCustomPlugin(destRoot, name, pluginBlood) {
  const dst = join(destRoot, name)
  mkdirSync(dst, { recursive: true })
  copyFileSync(join(fixturesRoot, name, "manifest.json"), join(dst, "manifest.json"))
  copyFileSync(join(fixturesRoot, name, "types.json"), join(dst, "types.json"))
  if (pluginBlood) {
    writeFileSync(join(dst, "plugin.blood"), pluginBlood)
  }
  return dst
}

const INFERNO_STUB_DRIVER = `namespace inferno_stub

pub fn handle(req: std.json.Value) -> std.json.Value fails { tm.DriverError } {
    let fn_name = tm.json_get_str(req, "fn") ?? ""
    if fn_name == "plan" { return tm.json_obj([]) }
    if fn_name == "manifest" {
        return tm.json_obj([("name", tm.json_str("inferno")), ("caps", tm.json_list([]))])
    }
    if fn_name == "getSources" || fn_name == "inferno.platform.getSources" {
        return tm.json_obj([
            ("hash", tm.json_str("sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")),
            ("files", tm.json_u64(4u64)),
        ])
    }
    fail tm.DriverError.new("unknown_fn", "inferno stub has no function '$fn_name'")
}
`

const SSH_STUB_DRIVER = `namespace ssh_stub

pub fn handle(req: std.json.Value) -> std.json.Value fails { tm.DriverError } {
    let fn_name = tm.json_get_str(req, "fn") ?? ""
    let input = tm.json_get_opt(req, "input") ?? tm.json_obj([])
    if fn_name == "plan" { return tm.json_obj([]) }
    if fn_name == "manifest" {
        return tm.json_obj([("name", tm.json_str("ssh")), ("caps", tm.json_list([]))])
    }
    if fn_name == "read" {
        let physical = tm.json_get_str(input, "physical") ?? ""
        let parts = physical.split(":")
        let host = if parts.len() > 0 { parts[0].clone() } else { "" }
        let path = if parts.len() > 1 { parts[1].clone() } else { "" }
        return tm.json_obj([
            ("physical", tm.json_str(physical)),
            ("props", tm.json_obj([
                ("host", tm.json_str(host)),
                ("path", tm.json_str(path)),
                ("content", tm.json_str("adopted-placeholder\\n")),
                ("mode", tm.json_str("0644")),
                ("owner", tm.json_str("root")),
                ("group", tm.json_str("root")),
            ])),
            ("outputs", tm.json_obj([
                ("sha256", tm.json_str("deadbeef")),
            ])),
        ])
    }
    fail tm.DriverError.new("unknown_fn", "ssh stub has no function '$fn_name'")
}
`

const PKI_STUB_DRIVER = `namespace pki_stub

pub fn handle(req: std.json.Value) -> std.json.Value fails { tm.DriverError } {
    let fn_name = tm.json_get_str(req, "fn") ?? ""
    if fn_name == "plan" { return tm.json_obj([]) }
    if fn_name == "manifest" {
        return tm.json_obj([("name", tm.json_str("pki")), ("caps", tm.json_list([]))])
    }
    fail tm.DriverError.new("unknown_fn", "pki stub has no function '$fn_name'")
}
`

const VULTR_STUB_DRIVER = `namespace vultr_stub

pub fn handle(req: std.json.Value) -> std.json.Value fails { tm.DriverError } {
    let fn_name = tm.json_get_str(req, "fn") ?? ""
    if fn_name == "plan" { return tm.json_obj([]) }
    if fn_name == "manifest" {
        return tm.json_obj([("name", tm.json_str("vultr")), ("caps", tm.json_list([]))])
    }
    if fn_name == "getBareMetal" || fn_name == "vultr.getBareMetal" {
        return tm.json_obj([
            ("bare_metal", tm.json_obj([
                ("id", tm.json_str("bm-test-1")),
                ("main_ip", tm.json_str("203.0.113.50")),
            ])),
        ])
    }
    fail tm.DriverError.new("unknown_fn", "vultr stub has no function '$fn_name'")
}
`

function startLoopback(t, handler) {
  return new Promise((resolveServer, rejectServer) => {
    const server = http.createServer((req, res) => {
      const chunks = []
      req.on("data", c => chunks.push(c))
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8")
        const reply = handler({ method: req.method, url: req.url, headers: req.headers, body })
        const headers = { ...(reply.headers ?? {}) }
        if (reply.raw !== undefined) {
          res.writeHead(reply.status ?? 200, headers)
          res.end(reply.raw)
        } else {
          if (!headers["content-type"]) headers["content-type"] = "application/json"
          res.writeHead(reply.status ?? 200, headers)
          res.end(JSON.stringify(reply.body ?? { ok: true }))
        }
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

test("v4/examples/inferno-hello locks, checks (ignoring nested app/ Blood package), and plans offline", { skip: !canCompileWasm }, async t => {
  const staged = mkdtempSync(join(scratchBase, "bwe-plugins-ih-"))
  t.after(() => rmSync(staged, { recursive: true, force: true }))
  const infernoDir = stageStubCustomPlugin(staged, "inferno", INFERNO_STUB_DRIVER)

  const p = makeProject(t, "inferno-hello")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  const src = readFileSync(join(repoRoot, "v4", "examples", "inferno-hello", "thermite.blood"), "utf8")
  p.write("thermite.blood", `// plugin build "thermite:build"\n// plugin inferno "${infernoDir}"\n${src}`)
  // Nested Blood package with an intentionally uncompilable standalone source file to prove
  // wasm_stage does not sweep app/ into the stack's guest package.
  p.write("app/package.blood", `Package {\n    name: "hello"\n    caps: []\n    deps: []\n}\n`)
  p.write("app/src/main.blood", `namespace hello\npub fn main() { this_must_not_be_staged_into_guest() }\n`)

  await p.runJson(["lock"])
  const chk = await p.runJson(["check"])
  assert.equal(chk.data.ok, true, JSON.stringify(chk.data))

  const plan = await p.runJson(["plan", "--stage", "dev"])
  assert.equal(plan.data.diagnostics.length, 0, JSON.stringify(plan.data.diagnostics))
  assert.equal(plan.data.complete, true, JSON.stringify(plan.data))
  assert.deepEqual(plan.data.changes.map(c => c.key).sort(), [
    "build.Build:hello",
    "inferno.fleet.App:hello/app",
  ])
})

test("v4/examples/mesh locks, checks (with root workspace.blood + nested pkg/*), and plans offline", { skip: !canCompileWasm }, async t => {
  const staged = mkdtempSync(join(scratchBase, "bwe-plugins-mesh-"))
  t.after(() => rmSync(staged, { recursive: true, force: true }))
  const infernoDir = stageStubCustomPlugin(staged, "inferno", INFERNO_STUB_DRIVER)

  const p = makeProject(t, "mesh")
  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  const src = readFileSync(join(repoRoot, "v4", "examples", "mesh", "thermite.blood"), "utf8")
  p.write("thermite.blood", `// plugin build "thermite:build"\n// plugin random "thermite:random"\n// plugin inferno "${infernoDir}"\n${src}`)
  p.write("workspace.blood", `Workspace { members: ["pkg/p2p_core"] }\n`)
  p.write("package.lock", `# dummy lock\n`)
  p.write("scripts/blood-rev", `0.0.26\n`)
  p.write("scripts/build-relay.sh", `#!/usr/bin/env bash\nexit 0\n`)
  for (const pkg of ["p2p_core", "p2p_stun", "p2p_ice", "p2p_relay", "p2p_relay_srv"]) {
    p.write(`pkg/${pkg}/package.blood`, `Package {\n    name: "${pkg}"\n    caps: []\n    deps: []\n}\n`)
    p.write(`pkg/${pkg}/lib.blood`, `namespace ${pkg}\npub fn noop() { not_part_of_thermite_stack() }\n`)
  }

  await p.runJson(["lock"])
  const chk = await p.runJson(["check"])
  assert.equal(chk.data.ok, true, JSON.stringify(chk.data))

  const plan = await p.runJson(["plan", "--stage", "dev"])
  assert.equal(plan.data.diagnostics.length, 0, JSON.stringify(plan.data.diagnostics))
  assert.equal(plan.data.complete, true, JSON.stringify(plan.data))
  assert.deepEqual(plan.data.changes.map(c => c.key).sort(), [
    "build.Build:p2p-relay",
    "inferno.fleet.App:p2p-relay/app",
    "random.Password:cluster-secret",
    "random.Password:turn-auth-secret",
    "random.Password:turn-nonce-secret",
  ])
})

test("v4/examples/inferno locks, checks, and plans dev offline with 8 plugins (including snake_case load_balancers)", { skip: !canCompileWasm }, async t => {
  const cfDevAccount = "00000000000000000000000000000001"
  const fakeSecrets = {
    "inferno/dev/CA_KEY": "fake_ca_key_secret_999111",
    "inferno/dev/VULTR_BGP_PASSWORD": "fake_bgp_password_999222",
    "inferno/dev/TAILSCALE_AUTHKEY": "fake_ts_authkey_999333",
  }
  const fakeVultrToken = "fake_vultr_api_token_999444"
  const fakeCfToken = "fake_cf_api_token_999555"
  const seen = []

  const baseUrl = await startLoopback(t, req => {
    const target = String(req.headers["x-amz-target"] || "")
    const auth = String(req.headers.authorization || "")
    seen.push({ method: req.method, url: req.url, target })

    if (req.method === "POST" && req.body.includes("Action=GetCallerIdentity")) {
      const acct = auth.includes("AKIADEV2222222222222")
        ? "222222222222"
        : auth.includes("AKIAPROD333333333333")
          ? "333333333333"
          : "111111111111"
      return {
        status: 200,
        body: {
          GetCallerIdentityResponse: {
            GetCallerIdentityResult: {
              Account: acct,
              Arn: `arn:aws:iam::${acct}:user/thermite-test`,
              UserId: `AIDATEST${acct}`,
            },
          },
        },
      }
    }
    if (req.method === "POST" && target.endsWith("GetSecretValue")) {
      const parsed = JSON.parse(req.body || "{}")
      const id = parsed.SecretId || ""
      const val = fakeSecrets[id]
      if (!val) return { status: 404, body: { __type: "ResourceNotFoundException", Message: `missing ${id}` } }
      return {
        status: 200,
        body: {
          ARN: `arn:aws:secretsmanager:us-east-1:111111111111:secret:${id}-AbCdEf`,
          Name: id,
          VersionId: "00000000-0000-0000-0000-000000000001",
          SecretString: val,
          VersionStages: ["AWSCURRENT"],
        },
      }
    }
    // S3 HeadBucket / GetBucketTagging for adopting example-inferno-dev.
    const path = req.url.split("?")[0]
    if (req.method === "HEAD" && path === "/example-inferno-dev") {
      return { status: 200, headers: { "x-amz-bucket-region": "us-east-1" }, raw: "" }
    }
    if (req.method === "GET" && path === "/example-inferno-dev" && req.url.includes("tagging")) {
      return {
        status: 200,
        headers: { "content-type": "application/xml" },
        raw: `<Tagging xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><TagSet/></Tagging>`,
      }
    }
    // Cloudflare callerIdentity
    if (req.method === "GET" && path === "/accounts") {
      return {
        status: 200,
        body: {
          success: true,
          errors: [],
          messages: [],
          result: [{ id: cfDevAccount, name: "example-dev" }],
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
    return { status: 404, body: { success: false, errors: [{ code: 10007, message: `unhandled ${req.method} ${req.url}` }] } }
  })

  const staged = mkdtempSync(join(scratchBase, "bwe-plugins-inf-"))
  t.after(() => rmSync(staged, { recursive: true, force: true }))
  const awsDir = stageBloodCloudPlugin(staged, "aws")
  const cfDir = stageBloodCloudPlugin(staged, "cloudflare")
  const infernoDir = stageStubCustomPlugin(staged, "inferno", INFERNO_STUB_DRIVER)
  const pkiDir = stageStubCustomPlugin(staged, "pki", PKI_STUB_DRIVER)
  const sshDir = stageStubCustomPlugin(staged, "ssh", SSH_STUB_DRIVER)
  const vultrDir = stageStubCustomPlugin(staged, "vultr", VULTR_STUB_DRIVER)

  const p = makeProject(t, "inferno")
  // Two AWS profiles so the two AWS instances (111111111111 and 222222222222) verify independently.
  const awsCredsDir = join(p.home, ".aws")
  mkdirSync(awsCredsDir, { recursive: true })
  writeFileSync(join(awsCredsDir, "credentials"), [
    "[secrets]",
    "aws_access_key_id = AKIASECRETS111111111",
    "aws_secret_access_key = test-secret-key-secrets",
    "",
    "[dev]",
    "aws_access_key_id = AKIADEV2222222222222",
    "aws_secret_access_key = test-secret-key-dev",
    "",
  ].join("\n"))
  writeFileSync(join(awsCredsDir, "config"), [
    "[profile secrets]",
    "sso_account_id = 111111111111",
    "region = us-east-1",
    "",
    "[profile dev]",
    "sso_account_id = 222222222222",
    "region = us-east-1",
    "",
  ].join("\n"))

  await p.runJson(["init"])
  rmSync(join(p.cwd, "thermite.js"))

  // Match inferno's real layout: stack lives in `infra/`, sibling `infernod/infernod.service`.
  const src = readFileSync(join(repoRoot, "v4", "examples", "inferno", "thermite.blood"), "utf8")
  const header = [
    `// plugin aws "${awsDir}"`,
    `// plugin cloudflare "${cfDir}"`,
    `// plugin build "thermite:build"`,
    `// plugin file "thermite:file"`,
    `// plugin inferno "${infernoDir}"`,
    `// plugin pki "${pkiDir}"`,
    `// plugin ssh "${sshDir}"`,
    `// plugin vultr "${vultrDir}"`,
  ].join("\n")
  p.write("infra/thermite.blood", `${header}\n${src}`)
  p.write("infra/build-infernod.sh", "#!/usr/bin/env sh\nexit 0\n")
  p.write("infernod/infernod.service", "[Unit]\nDescription=infernod placeholder\n")

  const infraDir = join(p.cwd, "infra")
  const cloudEnv = {
    AWS_REGION: "us-east-1",
    AWS_ENDPOINT_URL: baseUrl,
    CLOUDFLARE_BASE_URL: baseUrl,
  }

  await p.runJson(["lock"], { dir: infraDir, extraEnv: cloudEnv })
  const chk = await p.runJson(["check"], { dir: infraDir, extraEnv: cloudEnv })
  assert.equal(chk.data.ok, true, JSON.stringify(chk.data))

  await p.runJson(["stage", "new", "dev"], { dir: infraDir })
  await p.run(["secret", "set", "vultr", "--stage", "dev"], { dir: infraDir, input: fakeVultrToken })
  await p.run(["secret", "set", "cloudflare", "--stage", "dev"], { dir: infraDir, input: fakeCfToken })

  const plan = await p.runJson(["plan", "--stage", "dev"], { dir: infraDir, extraEnv: cloudEnv })
  assert.equal(plan.data.diagnostics.length, 0, JSON.stringify({ diagnostics: plan.data.diagnostics, seen }))
  assert.equal(plan.data.complete, true, JSON.stringify({ complete: plan.data.complete, cuts: plan.data.cuts, seen }))

  const keys = plan.data.changes.map(c => c.key).sort()
  // Spot-check every resource family and exact logical IDs, plus total count.
  const expected = [
    "aws.iam.Role:inferno-dev-deploy-hello",
    "aws.iam.Role:inferno-dev-deploy-opentunnel",
    "aws.iam.Role:inferno-dev-deploy-p2p-relay",
    "aws.iam.Role:inferno-dev-edge-reconciler",
    "aws.iam.Role:inferno-dev-node",
    "aws.iam.RolePolicy:inferno-dev-deploy-hello-policy",
    "aws.iam.RolePolicy:inferno-dev-deploy-opentunnel-policy",
    "aws.iam.RolePolicy:inferno-dev-deploy-p2p-relay-policy",
    "aws.iam.RolePolicy:inferno-dev-edge-reconciler-policy",
    "aws.iam.RolePolicy:inferno-dev-node-fleet",
    "aws.rolesanywhere.Profile:inferno-dev-profile",
    "aws.rolesanywhere.TrustAnchor:inferno-dev-trust-anchor",
    "aws.s3.Bucket:inferno-bucket",
    "aws.s3.BucketPolicy:inferno-bucket-policy",
    "build.Build:infernod",
    "cloudflare.dns.Record:inferno-dev-box",
    "cloudflare.dns.Record:inferno-dev-box-vultr-lhr-2001",
    "cloudflare.dns.Record:inferno-dev-wildcard",
    "cloudflare.loadBalancers.LoadBalancer:inferno-dev-lb",
    "cloudflare.loadBalancers.Monitor:inferno-dev-tcp-443",
    "cloudflare.loadBalancers.Pool:inferno-dev-pool-ewr",
    "cloudflare.loadBalancers.Pool:inferno-dev-pool-lhr",
    "inferno.platform.Artifact:platform-infernod",
    "inferno.platform.Release:platform-infernod-release",
    "pki.ClientCert:vultr-ewr-2001-client-cert",
    "pki.ClientCert:vultr-lhr-2001-client-cert",
    "vultr.BareMetal:vultr-ewr-2001",
    "vultr.BareMetal:vultr-ewr-builder-2001",
    "vultr.BareMetal:vultr-lhr-2001",
    "vultr.ReservedIp:vip-ewr",
    "vultr.ReservedIp:vip-lhr",
    "vultr.SshKey:ssh",
    "vultr.Vpc:private-ewr",
    "vultr.Vpc:private-lhr",
    // Builder ssh.File (4)
    "ssh.File:vultr-ewr-builder-2001-builder-egress-nft",
    "ssh.File:vultr-ewr-builder-2001-builder-egress-unit",
    "ssh.File:vultr-ewr-builder-2001-firewall",
    "ssh.File:vultr-ewr-builder-2001-inferno-firewall",
    // General ingress boxes ssh.File (17 each)
    ...["vultr-ewr-2001", "vultr-lhr-2001"].flatMap(h => [
      `ssh.File:${h}-bgp`,
      `ssh.File:${h}-bgp-password`,
      `ssh.File:${h}-cpu-performance-unit`,
      `ssh.File:${h}-dnsmasq-peers`,
      `ssh.File:${h}-firewall`,
      `ssh.File:${h}-inferno-bgp`,
      `ssh.File:${h}-inferno-firewall`,
      `ssh.File:${h}-inferno-host`,
      `ssh.File:${h}-inferno-vpc`,
      `ssh.File:${h}-inferno-wg`,
      `ssh.File:${h}-infernod-helper`,
      `ssh.File:${h}-infernod-unit`,
      `ssh.File:${h}-pki-cert`,
      `ssh.File:${h}-pki-key`,
      `ssh.File:${h}-roles-anywhere`,
      `ssh.File:${h}-vpc`,
      `ssh.File:${h}-wg-enabled`,
    ]),
  ].sort()
  assert.deepEqual(keys, expected)

  // Integral f64 literals must serialize without a trailing .0 (matching v3 JS JSON.stringify),
  // while fractional values like coordinates stay floats.
  assert.ok(plan.stdout.includes('"ttl": 60'), "expected integral ttl 60 without .0")
  assert.ok(!plan.stdout.includes('"ttl": 60.0'), "unexpected ttl 60.0")
  assert.ok(plan.stdout.includes('"durationSeconds": 3600'), "expected integral durationSeconds 3600")
  assert.ok(plan.stdout.includes('"latitude": 40.7357'), "expected fractional latitude 40.7357")

  // None of the fake secret values may leak into plan stdout or stderr.
  for (const val of [...Object.values(fakeSecrets), fakeVultrToken, fakeCfToken]) {
    assert.ok(!plan.stdout.includes(val), `plan stdout leaked secret ${val}`)
    assert.ok(!plan.stderr.includes(val), `plan stderr leaked secret ${val}`)
  }
})

test("v4/examples/shop and thorn-cache pass thermite check", { skip: !canCompileWasm }, async t => {
  const staged = mkdtempSync(join(scratchBase, "bwe-plugins-st-"))
  t.after(() => rmSync(staged, { recursive: true, force: true }))
  const awsDir = stageBloodCloudPlugin(staged, "aws")
  const cfDir = stageBloodCloudPlugin(staged, "cloudflare")

  const shop = makeProject(t, "shop-check")
  await shop.runJson(["init"])
  rmSync(join(shop.cwd, "thermite.js"))
  shop.write("thermite.blood", `// plugin aws "${awsDir}"\n// plugin cloudflare "${cfDir}"\n${readFileSync(join(repoRoot, "v4/examples/shop/thermite.blood"), "utf8")}`)
  await shop.runJson(["lock"])
  const shopChk = await shop.runJson(["check"])
  assert.equal(shopChk.data.ok, true, JSON.stringify(shopChk.data))

  const thorn = makeProject(t, "thorn-check")
  await thorn.runJson(["init"])
  rmSync(join(thorn.cwd, "thermite.js"))
  thorn.write("thermite.blood", `// plugin cloudflare "${cfDir}"\n${readFileSync(join(repoRoot, "v4/examples/thorn-cache/thermite.blood"), "utf8")}`)
  await thorn.runJson(["lock"])
  const thornChk = await thorn.runJson(["check"])
  assert.equal(thornChk.data.ok, true, JSON.stringify(thornChk.data))
})
