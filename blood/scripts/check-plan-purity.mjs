#!/usr/bin/env node
// Run from anywhere with Blood on PATH: node blood/scripts/check-plan-purity.mjs
// Compile actual planning functions with accidental reads. Nothing here runs a probe.
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const out = join(root, "out")
mkdirSync(out, { recursive: true })
const cwd = mkdtempSync(join(out, "plan-purity-"))
const probes = [
  ["Clock", "resource", "thermite.plan_resource", "let _ = std.sys.Clock.now()"],
  ["Fs", "plan", "thermite.changes_of", 'let _ = std.sys.Fs.read_text("unexpected") ?? ""'],
  ["Net", "plan", "thermite_assemble_plan", "thermite_probe_network()"],
  ["Clock", "plan", "thermite_evaluate", "let _ = std.sys.Clock.now()"],
]

function check(service) {
  const result = spawnSync("blood", ["check"], { cwd, encoding: "utf8" })
  if (result.error) throw result.error
  const log = result.stdout + result.stderr
  if (!service && result.status === 0) return
  if (service && result.status !== 0 && (log.includes(`this call needs \`std.sys.${service}\``) || log.includes("rejected service_wiring"))) return
  throw new Error(service ? `expected missing std.sys.${service}:\n${log}` : log)
}

try {
  for (const name of ["workspace.blood", "thermite", "runtime", "pkg", "tmcli", "embedding"]) {
    cpSync(join(root, name), join(cwd, name), { recursive: true })
  }
  // A positive control for each operation rules out syntax errors and unavailable APIs.
  writeFileSync(join(cwd, "thermite", "purity_probe.blood"), `namespace thermite;

priv fn thermite_probe_network() needs { std.sys.Net } fails { std.sys.IoError } {
    let fd = std.sys.Net.connect(2130706433u32, 80u16, .None)?
    defer { std.sys.Net.close(move fd) ?? () }
    let bytes = std.bytes.Bytes.new()
    let _ = std.sys.Net.recv(fd, mut bytes)?
}

priv fn thermite_probe_control() needs { std.sys.Clock, std.sys.Fs, std.sys.Net } {
    ${probes[0][3]}
    ${probes[1][3]}
    thermite_probe_network() ?? ()
}
`)
  check()
  console.log("ok: planner and explicitly authorized reads compile")
  for (const [service, file, name, read] of probes) {
    const path = join(cwd, "thermite", `${file}.blood`)
    const source = readFileSync(path, "utf8")
    const start = source.indexOf(`fn ${name}(`)
    const body = source.indexOf(" {\n", start)
    if (start < 0 || body < 0) throw new Error(`missing function ${name}`)
    const statement = service === "Net" ? `${read} ?? ()` : read
    writeFileSync(path, `${source.slice(0, body + 3)}    ${statement}\n${source.slice(body + 3)}`)
    check(service)
    console.log(`ok: ${name} rejected std.sys.${service}`)
    writeFileSync(path, source)
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
