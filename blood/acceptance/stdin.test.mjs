import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const bin = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), "thermite-stdin-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { ...process.env, XDG_CACHE_HOME: join(cwd, ".cache") }
  execFileSync(bin, ["init"], { cwd, env, timeout: 10000 })

  function set(options, status = 0) {
    const result = spawnSync(bin, ["secret", "set", "sample", "--json"], {
      cwd, env, encoding: "utf8", timeout: 10000, ...options,
    })
    assert.ifError(result.error)
    assert.equal(result.status, status, result.stderr || result.stdout)
    return JSON.parse(result.stdout)
  }
  return { cwd, set }
}

test("secret set leaves the existing value intact on a stdin read error", (t) => {
  const { cwd, set } = project(t)
  set({ input: "synthetic value" })
  const store = join(cwd, ".thermite", "secrets.json")
  const before = readFileSync(store)
  // Reading a write-only file descriptor fails with EBADF rather than returning EOF.
  const fd = openSync(join(cwd, "write-only"), "w")
  t.after(() => closeSync(fd))
  const { diagnostics } = set({ stdio: [fd, "pipe", "pipe"] }, 1)
  assert.equal(diagnostics[0].code, "E_STDIN")
  assert.match(diagnostics[0].message, /stdin/)
  assert.ok(diagnostics[0].fix)
  assert.deepEqual(readFileSync(store), before)
})

test("secret set accepts clean EOF and trims trailing CR/LF even to an empty value", (t) => {
  const { set } = project(t)
  const value = set({ input: "one\ntwo" }).fingerprint
  assert.match(value, /^fp:/)
  assert.equal(set({ input: "one\ntwo\r\n" }).fingerprint, value)
  const empty = set({ input: "" }).fingerprint
  assert.match(empty, /^fp:/)
  assert.notEqual(empty, value)
  assert.equal(set({ input: "\r\n" }).fingerprint, empty)
})
