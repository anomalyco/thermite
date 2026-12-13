#!/usr/bin/env node
// Writes the plan cases of the scenarios (cases/plan_scenarios.json) and their fixtures (fixtures/scenario-*.json):
// a plan of each scenario's program as it stands before its first step, and one at every step that runs plan, with
// what the steps before it did made again by the fixture (overlays, removed files, changes to the fake cloud, locks,
// deploys, applies, refreshes, destroys). A step the fixture can't make again (a command in the background, a plan
// named by the step that made it) ends the scenario's cases there; the fake cloud serves every chaos rule.
//
// A step with a crash point is a case of its own (cases/crash_scenarios.json): the command the crash point kills, what
// it left on disk, then the steps after it up to the first that applies or destroys again (the recovery), and what
// they leave. The fixture then makes the killed command again and goes on.
//
//   node blood/parity/scenario-cases.mjs
import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"

const here = dirname(new URL(import.meta.url).pathname)
const repo = join(here, "../..")
const scenarios = join(repo, "scenarios")
const fixtures = join(here, "fixtures")
for (const f of readdirSync(fixtures)) if (f.startsWith("scenario-")) rmSync(join(fixtures, f))

const slug = (s) => s.replace(/[^a-z0-9]+/gi, "-").replace(/-+$/, "")
const ids = []
for (const group of readdirSync(scenarios).sort()) {
  if (group === "plugins" || !existsSync(join(scenarios, group)) || group.endsWith(".md")) continue
  for (const one of readdirSync(join(scenarios, group)).sort()) {
    if (existsSync(join(scenarios, group, one, "scenario.json"))) ids.push(group + "/" + one)
  }
}

// The steps after a crash, as a case's "and", up to and with the first that applies or destroys again; null when one of
// them is more than a command, a wait and changes to the fake cloud, or another directory's.
function recovery(after, dir, stage) {
  const and = []
  for (const step of after) {
    if ((step.dir ?? ".") !== dir || (step.stage ?? stage) !== stage || step.use || (step.remove ?? []).length || step.fill || step.background || step.join || step.stdin) return null
    if ((step.args ?? []).some((a) => a.startsWith("$plan:"))) return null
    if (step.sleepMs) and.push({ sleep: step.sleepMs })
    for (const change of step.cloud ?? []) and.push({ cloud: change })
    const words = step.run === "deploy" ? null : [step.run, ...(step.args ?? [])]
    if (step.run === "deploy") and.push(["apply"], ["apply"], ["plan"])
    else if (["apply", "destroy", "plan", "refresh", "status", "abort"].includes(step.run)) and.push(words)
    else return null
    if (["apply", "deploy", "destroy"].includes(step.run)) return and
  }
  return and.length ? and : null
}

const cases = []
for (const id of ids) {
  const scenario = JSON.parse(readFileSync(join(scenarios, id, "scenario.json"), "utf8"))
  const steps = [{ do: "run", words: ["lock", "--json"] }]
  const staged = new Set()
  let keyed = false
  const usesPlan = JSON.stringify(scenario.steps).includes('"$plan"')
  const stageOf = (step) => step.stage ?? scenario.stage ?? "dev"
  const make = (dir, stage, env) => {
    if (staged.has(dir + "@" + stage)) return
    staged.add(dir + "@" + stage)
    steps.push({ do: "run", dir, words: ["stage", "new", stage, "--json"], env })
    if (!keyed) {
      // The project key, made once, so both binaries seal and fingerprint with the same one.
      steps.push({ do: "run", dir, words: ["status", "--stage", stage, "--json"], env })
      keyed = true
    }
  }
  const emit = (n, label, dir, stage, env, args, command = "plan", and = [], area = command) => {
    const name = "scenario-" + slug(id) + "-" + n
    writeFileSync(join(fixtures, name + ".json"), JSON.stringify({ about: `scenarios/${id} as its runner leaves it before ${label}.`, scenario: id, steps: structuredClone(steps) }, null, 1) + "\n")
    const c = { area, name: `scenario ${id} ${label}`, fixture: name, args: [command, "--stage", stage, "--json", ...args], tape: true }
    if (dir !== ".") c.cwd = dir
    if (command === "destroy" || command === "apply") c.unordered = true
    if (and.length) c.and = and.map((words) => (Array.isArray(words) ? [...words, "--stage", stage, "--json"] : words))
    if (Object.keys(env).length) c.env = env
    cases.push(c)
    return c
  }
  // The program as it stands before the first step.
  const first = scenario.steps[0]
  if (first.run !== "plan" || first.use || (first.remove ?? []).length || (first.cloud ?? []).length) {
    make(first.dir ?? ".", stageOf(first), first.env ?? {})
    emit(0, "before its steps", first.dir ?? ".", stageOf(first), first.env ?? {}, [])
  }
  let n = 0
  for (const step of scenario.steps) {
    n += 1
    const dir = step.dir ?? "."
    const stage = stageOf(step)
    const env = step.env ?? {}
    const label = "step " + n + (step.name ? " (" + step.name + ")" : "")
    if (step.background || step.join) break
    if ((step.args ?? []).some((a) => a.startsWith("$plan:"))) break
    const crash = (step.cloud ?? []).some((c) => Object.keys(c)[0] === "chaos" && /"crash":"(before|after)"/.test(JSON.stringify(c)))
    if (step.use) {
      steps.push({ do: "copy", from: `scenarios/${id}/${step.use}`, to: dir })
      if (step.run !== "lock") steps.push({ do: "run", words: ["lock", "--json"] })
    }
    // A wait the runner makes before the step: after a crash point, for the dead run's lock to expire.
    if (step.sleepMs) steps.push({ do: "sleep", ms: step.sleepMs })
    for (const file of step.remove ?? []) steps.push({ do: "rm", path: join(dir, file) })
    if (step.fill && Object.keys(step.fill).length) steps.push({ do: "fill", dir, fill: step.fill })
    for (const change of step.cloud ?? []) steps.push({ do: "cloud", change })
    const run = step.run
    if (crash) {
      if (!["apply", "deploy", "destroy"].includes(run)) break
      make(dir, stage, env)
      const command = run === "deploy" ? "apply" : run
      const and = recovery(scenario.steps.slice(n), dir, stage)
      if (and === null) break
      const c = emit(n, label, dir, stage, env, step.args ?? [], command, and, "crash")
      c.killed = true
      c.journal = [".thermite/state"]
      c.files = [".thermite/state"]
      // What the fixture can't make the same twice: the killed command, as a scenario's runner runs it.
      steps.push({ do: "run", dir, words: [command, "--stage", stage, "--json", ...(step.args ?? [])], env, ok: false })
      continue
    }
    if (run === "none") continue
    if (run === "lock") { steps.push({ do: "run", dir, words: ["lock", "--json"], env, ok: false }); continue }
    if (run === "stage new") { steps.push({ do: "run", dir, words: ["stage", "new", stage, "--json"], env, ok: false }); staged.add(dir + "@" + stage); continue }
    make(dir, stage, env)
    if (run === "plan") {
      emit(n, label, dir, stage, env, step.args ?? [])
      // A later step applies the plan saved last: the fixture saves it as the runner did.
      if (usesPlan) steps.push({ do: "run", dir, words: ["plan", "--stage", stage, "--json", ...(step.args ?? [])], env, ok: false })
      continue
    }
    // A deploy is an apply until it converges and once more: its case is the first apply, a second, and a plan.
    if (run === "deploy") emit(n, label, dir, stage, env, [], "apply", [["apply"], ["plan"]])
    if (run === "apply") emit(n, label, dir, stage, env, step.args ?? [], "apply")
    if (run === "deploy") { steps.push({ do: "deploy", dir, stage, env }); continue }
    if (run === "destroy" || run === "teardown") emit(n, label, dir, stage, env, step.args ?? [], "destroy")
    if (run === "teardown") { steps.push({ do: "run", dir, words: ["destroy", "--stage", stage, "--json"], env, ok: false }); continue }
    if (run === "refresh") emit(n, label, dir, stage, env, step.args ?? [], "refresh")
    if (["apply", "refresh", "destroy", "status", "abort"].includes(run)) {
      steps.push({ do: "run", dir, words: [run, "--stage", stage, "--json", ...(step.args ?? [])], env, ok: false })
      continue
    }
    break
  }
}
writeFileSync(join(here, "cases", "plan_scenarios.json"), JSON.stringify(cases.filter((c) => c.area === "plan"), null, 1) + "\n")
writeFileSync(join(here, "cases", "refresh_scenarios.json"), JSON.stringify(cases.filter((c) => c.area === "refresh"), null, 1) + "\n")
writeFileSync(join(here, "cases", "apply_scenarios.json"), JSON.stringify(cases.filter((c) => c.area === "apply"), null, 1) + "\n")
writeFileSync(join(here, "cases", "crash_scenarios.json"), JSON.stringify(cases.filter((c) => c.area === "crash"), null, 1) + "\n")
writeFileSync(join(here, "cases", "destroy_scenarios.json"), JSON.stringify(cases.filter((c) => c.area === "destroy"), null, 1) + "\n")
console.log(cases.length + " cases")