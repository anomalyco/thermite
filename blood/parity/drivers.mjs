#!/usr/bin/env node
// Run plugin test against the local fake. For the historical cross-host driver comparison,
// supply an explicit reference binary: it serves the fake and creates the project.
// node blood/parity/drivers.mjs github [--blood <bin>] [--only named] [--reference <bin> [--limit n]]
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync, cpSync, rmSync } from "node:fs"
import { join, resolve, dirname } from "node:path"

const argv = process.argv.slice(2)
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
const here = dirname(new URL(import.meta.url).pathname)
const repo = join(here, "../..")
const reference = flag("--reference") ?? flag("--rust")
const blood = resolve(flag("--blood") ?? join(repo, "blood/out/thermite"))
const plugin = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--")))
const limit = Number(flag("--limit") ?? 100000)
const only = flag("--only")
// Scratch on disk (/tmp may be memory), as parity.mjs has it.
const scratchRoot = process.env.THERMITE_SCRATCH || join(dirname(new URL(import.meta.url).pathname), "..", "out", "tmp")
mkdirSync(scratchRoot, { recursive: true })
const scratch = mkdtempSync(join(scratchRoot, "thermite-drivers-"))
process.env.TMPDIR = scratch
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(signal, () => {
    rmSync(scratch, { recursive: true, force: true })
    process.exit(code)
  })
}

if (!reference) {
  if (!plugin || argv.includes("--limit")) throw new Error("use <plugin> [--only text]; --limit needs --reference")
  const args = ["plugin", "test", join(repo, "plugins", plugin), "--json"]
  if (only) args.push("--only", only)
  delete process.env.THERMITE_RUNTIME_TAPE
  delete process.env.THERMITE_TAPE
  const result = spawnSync(blood, args, { stdio: "inherit" })
  rmSync(scratch, { recursive: true, force: true })
  process.exit(result.status ?? 1)
}
const rust = resolve(reference)
const fake = spawn(rust, ["plugin", "fake", join(repo, "plugins", plugin)], { stdio: ["ignore", "pipe", "inherit"] })
const served = await new Promise((done) => { let buf = ""; fake.stdout.on("data", (d) => { buf += d; const nl = buf.indexOf("\n"); if (nl >= 0) done(JSON.parse(buf.slice(0, nl))) }) })
const env = { ...process.env, CI: "1", NO_COLOR: "1", ...served.env, [served.base]: served.address }
if (served.token) env[served.token] = "test-token"
for (const name of ["THERMITE_RUNTIME_TAPE", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) delete env[name]

const run = (bin, args, cwd) => { const r = spawnSync(bin, args, { cwd, env, encoding: "utf8", timeout: 120000 }); return { code: r.status ?? -1, out: (r.stdout ?? "") + (r.stderr ?? "") } }
const mask = (text, dir) => text.split(dir).join("<dir>").replace(/prj_[0-9a-f]+/g, "prj_<id>").replace(/"(ms|duration_ms|elapsed_ms)": \d+/g, '"$1": <n>')

const tests = join(repo, "plugins", plugin, "tests")
const cases = readdirSync(tests).filter((f) => f.endsWith(".js") && f !== "fake.js" && !f.includes(".update.")).sort().filter((f) => !only || f.includes(only)).slice(0, limit)
const tally = { cases: 0, applied: 0, plan: 0, refresh: 0, destroy: 0, gone: 0 }
const diffs = []
for (const file of cases) {
  tally.cases += 1
  const base = join(scratch, file.replace(/[^a-z0-9]+/gi, "-"))
  mkdirSync(join(base, "plugins"), { recursive: true })
  symlinkSync(join(repo, "plugins", plugin), join(base, "plugins", plugin))
  writeFileSync(join(base, "thermite.js"), readFileSync(join(tests, file), "utf8"))
  run(rust, ["lock"], base)
  run(rust, ["stage", "new", "dev"], base)
  const applied = run(rust, ["apply", "--stage", "dev", "--json", "--yes"], base)
  if (applied.code !== 0) { diffs.push(file + ": the Rust apply failed: " + applied.out.slice(0, 300)); continue }
  tally.applied += 1
  for (const cmd of ["plan", "refresh"]) {
    const a = base + "-rust-" + cmd
    const b = base + "-blood-" + cmd
    cpSync(base, a, { recursive: true, dereference: false, verbatimSymlinks: true })
    cpSync(base, b, { recursive: true, dereference: false, verbatimSymlinks: true })
    const r = run(rust, [cmd, "--stage", "dev", "--json"], a)
    const g = run(blood, [cmd, "--stage", "dev", "--json"], b)
    const rm = mask(r.out, a)
    const gm = mask(g.out, b)
    if (r.code === g.code && rm === gm) tally[cmd] += 1
    else {
      // Shown from the first character that differs past a plan's ID (a digest of the rest, compared all the same),
      // so that what is shown is what differs.
      const shown = (text) => text.replace(/"plan": "sha256:[0-9a-f]{64}"/g, '"plan": "sha256:<plan>"')
      const rs = shown(rm)
      const gs = shown(gm)
      let at = 0
      while (at < rs.length && at < gs.length && rs[at] === gs[at]) at += 1
      const from = Math.max(0, at - 120)
      diffs.push(file + ": " + cmd + ": exit " + g.code + ", Rust " + r.code + "\n    rust:  …" + rs.slice(from, from + 500).replace(/\n/g, " ") + "\n    blood: …" + gs.slice(from, from + 500).replace(/\n/g, " "))
    }
  }
  const d = run(blood, ["destroy", "--stage", "dev", "--json", "--yes"], base)
  if (d.code === 0) tally.destroy += 1
  else diffs.push(file + ": the Blood destroy failed (" + d.code + "): " + d.out.slice(0, 400).replace(/\n/g, " "))
  const after = run(rust, ["refresh", "--stage", "dev", "--json"], base)
  if (after.code === 0 && !/"drift": \[\s*\{/.test(after.out) && d.code === 0) tally.gone += 1
}
fake.kill()
for (const d of diffs) console.log(d)
console.log(JSON.stringify({ plugin, ...tally }))
if (!argv.includes("--keep")) rmSync(scratch, { recursive: true, force: true })

if (!cases.length || diffs.length || tally.gone !== cases.length) process.exitCode = 1
