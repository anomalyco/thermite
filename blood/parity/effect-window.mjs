// Probe the window between RunEffect and its receipt. A matching exit code and final state
// do not imply exactly-once execution. Use a fresh project and a private fake for each host.
import { spawn, spawnSync } from "node:child_process"
import assert from "node:assert/strict"
import { once } from "node:events"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { change, seed, urlFor } from "./fakecloud.mjs"

const bins = process.argv.slice(2).map((bin) => resolve(bin))
if (!bins.length) throw new Error("usage: node blood/parity/effect-window.mjs <binary> ...")
const root = fileURLToPath(new URL("../..", import.meta.url))
const tmp = join(root, "blood/out/tmp")
mkdirSync(tmp, { recursive: true })
const scratch = mkdtempSync(join(tmp, "effect-window-"))
const port = join(scratch, "port")
const fake = spawn(process.execPath, [join(root, "blood/parity/fakecloud.mjs"), port], { stdio: "inherit" })
const ended = once(fake, "exit")
try {
  let address
  for (let i = 0; i < 500 && !address; i++) {
    try { address = readFileSync(port, "utf8") } catch (e) { if (e.code !== "ENOENT") throw e }
    if (!address) await delay(10)
  }
  if (!address) throw new Error("fake cloud did not start")
  for (const [i, bin] of bins.entries()) {
    const cwd = join(scratch, String(i))
    const file = join(cwd, "cloud.json")
    cpSync(join(root, "scenarios/plugins/fake"), join(cwd, "plugins/fake"), { recursive: true })
    writeFileSync(join(cwd, "thermite.js"), `const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
aws.command.Command("purge", { run: ["purge"], triggers: ["build"] }, { retry: { attempts: 5 } })
`)
    seed(file, {})
    change(file, { chaos: [{
      match: { kind: "create", key: "fake.command.Command:purge" }, times: 1,
      fail: { tag: "fake.Throttled", message: "Rate exceeded", transient: true },
    }] })
    const env = { PATH: process.env.PATH, HOME: cwd, TMPDIR: scratch, CI: "1", FAKE_ACCOUNT: "111111111111", FAKE_CLOUD_URL: urlFor(address, file) }
    function run(...args) {
      const r = spawnSync(bin, [...args, "--json"], { env, cwd, timeout: 60000, encoding: "utf8" })
      if (r.error) throw r.error
      if (r.status !== 0) throw new Error(`${bin} ${args.join(" ")}: ${r.stderr || r.stdout}`)
    }
    run("lock")
    run("stage", "new", "prod")
    const apply = () => run("apply", "--stage", "prod", "--yes")
    apply()
    const cloud = JSON.parse(readFileSync(file, "utf8"))
    const events = cloud.log.map((op) => op.kind)
    console.log(bin, events.join(" → "), "resources:", Object.keys(cloud.resources).length)
    if (events.filter((kind) => kind === "effect").length !== 1) process.exitCode = 1
    assert.equal(Object.keys(cloud.resources).length, 1)
    assert.deepEqual(cloud.data.effectReceipts, [])

    // A changed trigger and a distinct key with identical props both require new deliveries.
    const program = join(cwd, "thermite.js")
    writeFileSync(program, readFileSync(program, "utf8").replace('"build"', '"next"') +
      'aws.command.Command("other", { run: ["purge"], triggers: ["next"] })\n')
    apply()
    apply()
    const after = JSON.parse(readFileSync(file, "utf8"))
    const effects = after.log.slice(cloud.log.length).filter((op) => op.kind === "effect")
    assert.deepEqual(effects.map((op) => op.key).sort(), ["fake.command.Command:other", "fake.command.Command:purge"])
    assert.deepEqual(after.data.effectReceipts, [])
  }
} finally {
  fake.kill()
  await ended
  rmSync(scratch, { recursive: true, force: true })
}
