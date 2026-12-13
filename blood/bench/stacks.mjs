// Group inclusive userspace samples from the validated Blood runs only.
// Unwinding can stop before the host frame; a missing frame isn't a zero cost.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const groups = {
  lookup: /thermite_change_plugin\b/,
  world: /thermite\.EvalBoxMem\b/,
  start: /thermite\.change_start\b/,
  finish: /thermite\.change_finish\b/,
  save: /thermite\.Store\.save\b/,
  state: /thermite\.State\.json\b/,
  pass: /thermite\.run_pass\b/,
  driver: /thermite\.plugin_call\b/,
  compile: /ps\.comp_compile/,
  retain: /__blood_retain_/,
  drop: /__blood_drop_/,
}

const report = JSON.parse(readFileSync(process.argv[2], "utf8"))
if (!report.profiles) throw Error("expected a run.mjs --profile report")
const summary = {}
for (const [name, item] of Object.entries(report.cases)) {
  if (!item.valid) continue
  const hits = Object.fromEntries(Object.keys(groups).map(key => [key, 0]))
  let total = 0
  for (const sample of item.samples.blood) {
    const text = execFileSync("perf", ["script", "-i", sample.perf], { encoding: "utf8", maxBuffer: 128 << 20 })
    for (const stack of text.split("\n\n")) {
      if (!stack.includes("cpu-clock:u:")) continue
      total++
      for (const [key, pattern] of Object.entries(groups)) if (pattern.test(stack)) hits[key]++
    }
  }
  summary[name] = { total, hits }
}
console.log(JSON.stringify(summary, null, 2))
