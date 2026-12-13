// node blood/workers/exec-test.mjs blood/out/thermite
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { test } from "node:test"

const bin = resolve(process.argv[2])
const scratch = resolve(import.meta.dirname, "../out/tmp")

function project(t, program) {
  mkdirSync(scratch, { recursive: true })
  const cwd = mkdtempSync(`${scratch}/exec-`)
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(`${cwd}/thermite.js`, `const p = thermite.plugin("thermite:command", {})\n${program}`)
  function run(...args) {
    const result = spawnSync(bin, [...args, "--json"], {
      cwd, env: { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd }, encoding: "utf8", timeout: 15000,
    })
    assert.ifError(result.error)
    return result
  }
  for (const args of [["lock"], ["stage", "new", "dev"]]) {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr || result.stdout)
  }
  const result = run("apply", "--stage", "dev")
  const { rows } = JSON.parse(readFileSync(`${cwd}/.thermite/state/_root/dev.json`))
  return { cwd, result, rows }
}

test("independent commands rendezvous before either can finish", t => {
  // Each child must see the other's marker. Register the watcher before checking
  // for an already present file, so either start order works.
  const script = `
    const fs = require("node:fs")
    const [me, peer] = process.argv.slice(1)
    const guard = setTimeout(() => process.exit(1), 5000)
    const watch = fs.watch(".", check)
    let done = false
    function check() {
      if (done || !fs.existsSync(peer)) return
      done = true
      watch.close()
      clearTimeout(guard)
      console.log(me)
      console.error(peer)
    }
    fs.writeFileSync(me, "")
    check()`
  const command = (me, peer) => `p.Command("${me}", {run: ${JSON.stringify([process.execPath, "-e", script, me, peer])}})`
  const { result, rows } = project(t, `${command("a", "b")}\n${command("b", "a")}`)
  assert.equal(result.status, 0, result.stderr || result.stdout)
  for (const [me, peer] of [["a", "b"], ["b", "a"]]) {
    const { stdout, stderr } = rows[`command.Command:${me}`].outputs
    assert.equal(stdout, me)
    assert.equal(stderr, peer)
  }
})

test("a create deadline stops and reaps the child and keeps its intent", t => {
  const script = `
    const fs = require("node:fs")
    fs.writeFileSync("pid", String(process.pid))
    setTimeout(() => fs.writeFileSync("late", ""), 5000)`
  const run = JSON.stringify([process.execPath, "-e", script])
  const { cwd, result, rows } = project(t, `p.Command("slow", {run: ${run}}, {timeouts: {create: "1s"}})`)
  assert.equal(result.status, 1, result.stderr || result.stdout)
  assert.equal(JSON.parse((result.stderr || result.stdout).trim().split("\n").at(-1)).failed[0].tag, "E_TIMEOUT")
  assert.ok(rows["command.Command:slow"].pending)
  const pid = Number(readFileSync(`${cwd}/pid`))
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" })
  assert.throws(() => readFileSync(`${cwd}/late`), { code: "ENOENT" })
})
