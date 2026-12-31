// Opt in with THERMITE_TEST_R2=r2://account/bucket (the key kept in the bucket), or
// r2://account/bucket?keyId=fingerprint with THERMITE_R2_KEY_FILE.
// Requires the indefinite thermite-v1/ lock. Uses a fresh random project
// ID and leaves immutable history; only the built-in random plugin runs.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { source, value, dev } from "./backend-fake.mjs"

const backend = process.env.THERMITE_TEST_R2
const bin = process.env.THERMITE_BIN
  ? resolve(process.env.THERMITE_BIN)
  : fileURLToPath(new URL("../out/thermite", import.meta.url))

test("Cloudflare R2: conditional creates, independent writers, saved plans and sealed state", { skip: !backend }, async t => {
  const root = mkdtempSync(join(homedir(), ".thermite-test-r2-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const a = join(root, "a"), b = join(root, "b")
  mkdirSync(a)
  mkdirSync(b)
  async function run(cwd, args, input = "", env = {}) {
    const { error, stdout, stderr } = await new Promise(resolve => {
      const child = execFile(bin, [...args, "--json"], {
        cwd, env: { ...process.env, XDG_CACHE_HOME: join(root, "cache"), THERMITE_S3_ENDPOINT: "invalid", ...env }, timeout: 120000, maxBuffer: 8 << 20,
      }, (error, stdout, stderr) => resolve({ error, stdout, stderr }))
      child.stdin.end(input)
    })
    assert.ok(!(stdout + stderr).includes(value), "secret surfaced in CLI output")
    const result = JSON.parse(stdout.slice(stdout.lastIndexOf("\n{") + 1))
    if (error) throw new Error(`${args[0]}: ${JSON.stringify(result.diagnostics)}`)
    return result
  }
  const { project } = await run(a, ["init"])
  t.diagnostic(`disposable project: ${project.id}`)
  writeFileSync(join(a, "thermite.js"), source)
  await run(a, ["lock"])
  await run(a, ["backend", "set", backend])
  for (const name of ["thermite.js", "thermite.lock"]) copyFileSync(join(a, name), join(b, name))
  // Inspection and stage operations work without any encryption key (even on ?keyId= URLs).
  const keyless = { THERMITE_ENCRYPTION_KEY: undefined, THERMITE_ENCRYPTION_KEY_FILE: undefined, THERMITE_R2_KEY_FILE: undefined }
  await assert.rejects(run(b, ["stage", "ls"], "", { ...keyless, CLOUDFLARE_API_TOKEN: "", THERMITE_R2_TOKEN: "" }), /CLOUDFLARE_API_TOKEN/)
  const creates = await Promise.allSettled([a, b].map(dir => run(dir, ["stage", "new", "dev"], "", keyless)))
  assert.equal(creates.filter(r => r.status === "fulfilled").length, 1, String(creates[0].reason))
  assert.match(String(creates.find(r => r.status === "rejected").reason), /already exists|E_STAGE_EXISTS/)
  assert.deepEqual((await run(b, ["stage", "ls"], "", keyless)).stages, ["dev"])
  assert.equal((await run(b, ["status", ...dev], "", keyless)).resources, 0)
  if (backend.includes("?keyId=")) {
    const wrong = join(root, "wrong")
    writeFileSync(wrong, randomBytes(32).toString("hex"), { mode: 0o600 })
    await assert.rejects(run(b, ["secret", "set", "token", ...dev], value + "\n", { ...keyless, THERMITE_R2_KEY_FILE: wrong }), /E_STATE_KEY|THERMITE_ENCRYPTION_KEY/)
    await assert.rejects(run(b, ["secret", "set", "token", ...dev], value + "\n", keyless), /E_STATE_KEY|THERMITE_ENCRYPTION_KEY/)
  } else {
    // Bare r2:// (no ?keyId=) refuses to store secrets rather than writing them unencrypted or putting a key in R2.
    await assert.rejects(run(a, ["secret", "set", "token", ...dev], value + "\n", keyless), /E_STATE_KEY/)
    await run(b, ["stage", "rm", "dev"], "", keyless)
    return
  }
  const { fingerprint } = await run(a, ["secret", "set", "token", ...dev], value + "\n")
  const { plan } = await run(b, ["plan", ...dev])
  const applies = await Promise.allSettled([a, b].map(dir => run(dir, ["apply", ...dev, "--plan", plan])))
  assert.equal(applies.filter(r => r.status === "fulfilled").length, 1, String(applies[0].reason))
  assert.match(String(applies.find(r => r.status === "rejected").reason), /LOCK|STALE|held by|already running/i)
  const state = await run(b, ["status", ...dev])
  assert.equal(state.resources, 1)
  assert.equal(state.outputs.token.fingerprint, fingerprint)
  assert.match(state.outputs.id, /^[0-9a-f]{24}$/)
  await run(a, ["stage", "rm", "dev", "--force"])
  assert.deepEqual((await run(b, ["stage", "ls"])).stages, [])
  await run(b, ["stage", "new", "dev"])
  await assert.rejects(run(a, ["plan", ...dev]), /E_SECRET_MISSING/)
  const fresh = await run(b, ["secret", "set", "token", ...dev], value + "\n")
  assert.notEqual(fresh.fingerprint, fingerprint)
  await assert.rejects(run(a, ["apply", ...dev, "--plan", plan]), /E_PLAN|E_STALE/)
  assert.equal((await run(a, ["status", ...dev])).resources, 0)
  await run(b, ["stage", "rm", "dev"])
})
