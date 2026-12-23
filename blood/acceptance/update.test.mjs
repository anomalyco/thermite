// Run with node --test blood/acceptance/update.test.mjs.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const binary = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))

function currentTarget() {
  if (process.platform === "linux" && process.arch === "x64") return "linux-x64"
  if (process.platform === "linux" && process.arch === "arm64") return "linux-arm64"
  if (process.platform === "darwin" && process.arch === "arm64") return "macos-arm64"
  throw new Error(`unsupported test host ${process.platform}/${process.arch}`)
}

function makeTarGz(filename, content) {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8")
  const header = Buffer.alloc(512, 0)
  header.write(filename, 0, 100, "utf8")
  header.write("0000755\0", 100, 8, "ascii")
  header.write("0000000\0", 108, 8, "ascii")
  header.write("0000000\0", 116, 8, "ascii")
  header.write(data.length.toString(8).padStart(11, "0") + "\0", 124, 12, "ascii")
  header.write("00000000000\0", 136, 12, "ascii")
  header.fill(0x20, 148, 156)
  header.write("0", 156, 1, "ascii")
  header.write("ustar\0", 257, 6, "ascii")
  header.write("00", 263, 2, "ascii")
  let sum = 0
  for (let i = 0; i < 512; i++) sum += header[i]
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii")
  const pad = (512 - (data.length % 512)) % 512
  const tar = Buffer.concat([header, data, Buffer.alloc(pad, 0), Buffer.alloc(1024, 0)])
  return gzipSync(tar)
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex")
}

async function startServer(t, handler) {
  const server = createServer(handler)
  await new Promise(resolveListen => server.listen(0, "127.0.0.1", resolveListen))
  t.after(() => new Promise(resolveClose => server.close(() => resolveClose())))
  const { port } = server.address()
  return `http://127.0.0.1:${port}`
}

function makeTempDir(t, prefix) {
  const dir = mkdtempSync(join(homedir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function runBin(binPath, args, env) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(binPath, args, {
      env: { PATH: process.env.PATH, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", chunk => { stdout += chunk })
    child.stderr.on("data", chunk => { stderr += chunk })
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      rejectRun(new Error(`timed out running ${binPath} ${args.join(" ")}`))
    }, 30_000)
    child.on("error", err => { clearTimeout(timer); rejectRun(err) })
    child.on("close", (status, signal) => {
      clearTimeout(timer)
      resolveRun({ status, signal, stdout, stderr })
    })
  })
}

test("thermite update --check caches manifest with ETag and reuses it on 304", async t => {
  const target = currentTarget()
  const home = makeTempDir(t, ".thermite-upd-check-")
  const installDir = join(home, "bin")
  const cacheDir = join(home, "cache")
  mkdirSync(installDir, { recursive: true })
  const exe = join(installDir, "thermite")
  copyFileSync(binary, exe)
  chmodSync(exe, 0o755)
  writeFileSync(join(installDir, "install.json"), JSON.stringify({
    app: "thermite",
    artifact: "cli",
    channel: "stable",
    method: "direct",
    root: installDir,
  }))

  const archive = makeTarGz("thermite", "#!/bin/sh\necho ok\n")
  const digest = sha256(archive)
  const manifest = {
    schema: 1,
    app: "thermite",
    artifact: "cli",
    channel: "stable",
    sequence: 10,
    published_at: "2026-12-23T00:00:00Z",
    release: {
      version: "9.9.9",
      notes_url: "https://anoma.ly/thermite/releases/9.9.9",
      targets: {
        [target]: {
          url: `/release/thermite/files/${digest}/thermite-${target}.tar.gz`,
          sha256: digest,
          size: archive.length,
        },
      },
      distributions: [{ kind: "direct" }],
    },
  }

  let requests = []
  let mode = "ok"
  const origin = await startServer(t, (req, res) => {
    requests.push({ url: req.url, ua: req.headers["user-agent"], inm: req.headers["if-none-match"] })
    if (req.url === "/release/thermite/cli/stable.json") {
      if (mode === "rollback") {
        const older = { ...manifest, sequence: 9 }
        res.writeHead(200, { "content-type": "application/json", etag: '"seq-9"' })
        res.end(JSON.stringify(older))
        return
      }
      if (req.headers["if-none-match"] === '"seq-10"') {
        res.writeHead(304, { etag: '"seq-10"' })
        res.end()
        return
      }
      res.writeHead(200, { "content-type": "application/json", etag: '"seq-10"' })
      res.end(JSON.stringify(manifest))
      return
    }
    res.writeHead(404)
    res.end("not found")
  })

  const env = { HOME: home, XDG_CACHE_HOME: cacheDir, THERMITE_RELEASE_URL: origin }

  // 1st call: 200 OK
  const r1 = await runBin(exe, ["update", "--check", "--json"], env)
  assert.equal(r1.status, 0, `${r1.stdout}\n${r1.stderr}`)
  const j1 = JSON.parse(r1.stdout)
  assert.equal(j1.method, "direct")
  assert.equal(j1.channel, "stable")
  assert.equal(j1.latest, "9.9.9")
  assert.equal(j1.upToDate, false)
  assert.equal(j1.updateAvailable, true)
  assert.equal(j1.cached, false)
  assert.equal(j1.notesUrl, "https://anoma.ly/thermite/releases/9.9.9")
  assert.match(requests[0].ua, /^thermite\/stable\//)
  assert.equal(requests[0].inm, undefined)
  assert.ok(existsSync(join(cacheDir, "thermite", "release-stable.json")))

  // 2nd call: 304 Not Modified via If-None-Match
  const r2 = await runBin(exe, ["update", "--check", "--json"], env)
  assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`)
  const j2 = JSON.parse(r2.stdout)
  assert.equal(j2.cached, true)
  assert.equal(j2.latest, "9.9.9")
  assert.equal(requests[1].inm, '"seq-10"')

  // 3rd call: anti-rollback rejects sequence 9 < cached 10
  mode = "rollback"
  const r3 = await runBin(exe, ["update", "--check", "--json"], env)
  assert.equal(r3.status, 1, `${r3.stdout}\n${r3.stderr}`)
  const j3 = JSON.parse(r3.stdout)
  assert.equal(j3.diagnostics[0].code, "E_UPDATE_ROLLBACK")
})

test("thermite update rejects checksum mismatch and atomically swaps valid tarball on direct install", async t => {
  const target = currentTarget()
  const home = makeTempDir(t, ".thermite-upd-swap-")
  const installDir = join(home, "bin")
  const cacheDir = join(home, "cache")
  mkdirSync(installDir, { recursive: true })
  const exe = join(installDir, "thermite")
  copyFileSync(binary, exe)
  chmodSync(exe, 0o755)
  writeFileSync(join(installDir, "install.json"), JSON.stringify({
    app: "thermite",
    artifact: "cli",
    channel: "stable",
    method: "direct",
    root: installDir,
  }))

  const newScript = "#!/bin/sh\necho updated-thermite-9.9.9\n"
  const goodArchive = makeTarGz("thermite", newScript)
  const badArchive = Buffer.from(goodArchive)
  badArchive[badArchive.length - 1] ^= 0xff
  const digest = sha256(goodArchive)
  const filePath = `/release/thermite/files/${digest}/thermite-${target}.tar.gz`

  const manifest = {
    schema: 1,
    app: "thermite",
    artifact: "cli",
    channel: "stable",
    sequence: 12,
    published_at: "2026-12-23T00:00:00Z",
    release: {
      version: "9.9.9",
      targets: {
        [target]: { url: filePath, sha256: digest, size: goodArchive.length },
      },
      distributions: [{ kind: "direct" }],
    },
  }

  let serveCorrupt = true
  const origin = await startServer(t, (req, res) => {
    if (req.url === "/release/thermite/cli/stable.json") {
      res.writeHead(200, { "content-type": "application/json", etag: '"seq-12"' })
      res.end(JSON.stringify(manifest))
      return
    }
    if (req.url === filePath) {
      res.writeHead(200, { "content-type": "application/gzip" })
      res.end(serveCorrupt ? badArchive : goodArchive)
      return
    }
    res.writeHead(404)
    res.end("not found")
  })

  const env = { HOME: home, XDG_CACHE_HOME: cacheDir, THERMITE_RELEASE_URL: origin }

  // 1. Corrupted archive must be rejected and binary untouched
  const origSize = statSync(exe).size
  const rBad = await runBin(exe, ["update", "--json"], env)
  assert.equal(rBad.status, 1, `${rBad.stdout}\n${rBad.stderr}`)
  const jBad = JSON.parse(rBad.stdout)
  assert.equal(jBad.diagnostics[0].code, "E_UPDATE_INTEGRITY")
  assert.equal(statSync(exe).size, origSize)

  // 2. Valid archive atomically replaces binary and sets executable bits
  serveCorrupt = false
  const rGood = await runBin(exe, ["update", "--json"], env)
  assert.equal(rGood.status, 0, `${rGood.stdout}\n${rGood.stderr}`)
  const jGood = JSON.parse(rGood.stdout)
  assert.equal(jGood.updated, true)
  assert.equal(jGood.method, "direct")
  assert.equal(jGood.latest, "9.9.9")

  assert.equal(readFileSync(exe, "utf8"), newScript)
  assert.notEqual(statSync(exe).mode & 0o111, 0)
  const rSwapped = await runBin(exe, [], env)
  assert.equal(rSwapped.status, 0)
  assert.equal(rSwapped.stdout.trim(), "updated-thermite-9.9.9")
})

test("thermite update refuses to overwrite Thorn-managed and unmanaged installs", async t => {
  const target = currentTarget()
  const home = makeTempDir(t, ".thermite-upd-thorn-")
  const cacheDir = join(home, "cache")
  const thornBinDir = join(home, ".local", "share", "thorn", "store", "abc-thermite", "bin")
  mkdirSync(thornBinDir, { recursive: true })
  const thornExe = join(thornBinDir, "thermite")
  copyFileSync(binary, thornExe)
  chmodSync(thornExe, 0o755)

  const archive = makeTarGz("thermite", "#!/bin/sh\necho nope\n")
  const digest = sha256(archive)
  const manifest = {
    schema: 1,
    app: "thermite",
    artifact: "cli",
    channel: "stable",
    sequence: 15,
    published_at: "2026-12-23T00:00:00Z",
    release: {
      version: "9.9.9",
      targets: {
        [target]: {
          url: `/release/thermite/files/${digest}/thermite-${target}.tar.gz`,
          sha256: digest,
          size: archive.length,
        },
      },
      distributions: [{ kind: "direct" }, { kind: "thorn", version: "9.9.9", command: "thorn upgrade thermite" }],
    },
  }

  const origin = await startServer(t, (req, res) => {
    if (req.url === "/release/thermite/cli/stable.json") {
      res.writeHead(200, { "content-type": "application/json", etag: '"seq-15"' })
      res.end(JSON.stringify(manifest))
      return
    }
    res.writeHead(404)
    res.end("not found")
  })

  const env = { HOME: home, XDG_CACHE_HOME: cacheDir, THERMITE_RELEASE_URL: origin }

  // --check reports thorn method and guide command
  const rCheck = await runBin(thornExe, ["update", "--check", "--json"], env)
  assert.equal(rCheck.status, 0, `${rCheck.stdout}\n${rCheck.stderr}`)
  const jCheck = JSON.parse(rCheck.stdout)
  assert.equal(jCheck.method, "thorn")
  assert.equal(jCheck.command, "thorn upgrade thermite")

  // update refuses to overwrite and prints thorn upgrade command
  const origSize = statSync(thornExe).size
  const rRefuse = await runBin(thornExe, ["update"], env)
  assert.equal(rRefuse.status, 1)
  assert.match(rRefuse.stderr, /thorn upgrade thermite/)
  assert.equal(statSync(thornExe).size, origSize)

  // Unmanaged / source build without install.json also refuses to overwrite
  const unmanagedDir = join(home, "source-build")
  mkdirSync(unmanagedDir, { recursive: true })
  const unmanagedExe = join(unmanagedDir, "thermite")
  copyFileSync(binary, unmanagedExe)
  chmodSync(unmanagedExe, 0o755)
  const rSource = await runBin(unmanagedExe, ["update", "--json"], env)
  assert.equal(rSource.status, 1)
  const jSource = JSON.parse(rSource.stdout)
  assert.equal(jSource.diagnostics[0].code, "E_UPDATE_UNMANAGED")
  assert.match(jSource.diagnostics[0].fix, /anoma\.ly\/release\/thermite\/cli\/stable\/install/)
})