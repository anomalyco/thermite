import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { change, load, seed } from "../parity/fakecloud.mjs"
import { entry } from "./feedback.mjs"
import { grade } from "./grade.mjs"
import { counters, rows, serve, workspace } from "./workspace.mjs"

const maxApplies = 6
const lock = { name: "lock", dir: ".", args: [], run: "lock" }

function fill(dir, file, tokens, report) {
  const path = join(dir, "thermite.js")
  let program = readFileSync(path, "utf8")
  const resources = Object.values(load(file).resources)
  for (const [token, key] of Object.entries(tokens)) {
    const item = resources.find(item => item.state === "active" && item.key === key)
    if (!item) report(`no resource in the fake cloud has the key ${key}`)
    else program = program.replaceAll(token, () => item.physical)
  }
  writeFileSync(path, program)
}

// Every continuation is a new invocation. The final no-op probe isn't a continuation.
async function execute(ws, step, file, problems) {
  const { run } = step
  if (run !== "deploy" || step.join != null) {
    const ran = await ws.command(step, run === "teardown" ? "destroy" : run)
    return { ran, applies: run === "apply" && step.join == null ? 1 : 0 }
  }
  let ran
  let applies = 0
  do {
    ran = await ws.command(step, "apply")
    applies++
  } while (ran.result?.outcome === "incomplete" && applies < maxApplies)
  if (ran.result?.outcome === "converged") {
    const before = counters(file)
    const again = await ws.command(step, "apply")
    const mutations = counters(file).mutations - before.mutations
    const { outcome, applied } = again.result ?? {}
    if (again.exit !== "0" || outcome !== "converged" || mutations || !Array.isArray(applied) || applied.length) {
      problems.push(`a second apply was not a no-op: exit ${again.exit}, outcome ${outcome}, ${mutations} cloud mutations, applied ${JSON.stringify(applied)}`)
    }
  }
  return { ran, applies }
}

function known(value, fields) {
  for (const key of Object.keys(value)) if (!fields.split(" ").includes(key)) throw new Error(`unknown field ${key}`)
}

export async function runScenario(scenario, folder, options, outcome) {
  const { work, scenarios, bin, feedback, loose } = options
  const { problems, transcript } = outcome
  known(scenario, "id title source verdict notes issues stage env seed steps")
  for (const key of ["id", "title", "source", "verdict", "notes"]) {
    if (typeof scenario[key] !== "string") throw new Error(`missing or invalid ${key}`)
  }
  const root = join(work, scenario.id)
  const steps = scenario.steps.map(step => {
    known(step, "name dir use remove fill stage env cloud run args stdin background join sleepMs expect")
    if (!step.run) throw new Error("missing run")
    return { name: "", dir: ".", stage: scenario.stage ?? "dev", args: [], ...step }
  })
  const overlays = new Set(steps.filter(step => step.use).map(step => resolve(folder, step.use)))
  rmSync(root, { recursive: true, force: true })
  cpSync(folder, root, { recursive: true, filter: path => !overlays.has(path) })
  cpSync(join(scenarios, "plugins"), join(root, "plugins"), { recursive: true })
  const file = join(root, "fake-cloud.json")
  seed(file, scenario)
  const server = await serve(file)
  const ws = workspace(bin, root, scenario, file, server.url)
  let label = "initial lock"

  async function pin(index, step) {
    const ran = await ws.command(lock, "lock")
    if (ran.exit === "0" && ran.result != null) return true
    if (feedback) transcript.push(entry(index, { ...step, run: "lock" }, ran))
    else problems.push(`${label}: thermite lock failed: ${ran.stdout}${ran.stderr}`)
    return false
  }

  try {
    if (!await pin(0, lock)) return
    for (const [i, step] of steps.entries()) {
      label = `step ${i + 1}` + (step.name ? ` (${step.name})` : "")
      const notes = []
      const report = message => problems.push(`${label}: ${message}`)
      if (!feedback && step.sleepMs) await delay(step.sleepMs)
      const dir = join(root, step.dir)
      if (step.use) {
        cpSync(join(folder, step.use), dir, { recursive: true })
        if (step.run !== "lock" && !await pin(i + 1, step)) break
      }
      for (const path of step.remove ?? []) rmSync(join(dir, path), { recursive: true })
      if (step.fill && Object.keys(step.fill).length) {
        fill(dir, file, step.fill, feedback ? message => notes.push(message) : report)
      }
      for (const edit of step.cloud ?? []) {
        if (feedback && "chaos" in edit) continue
        try {
          change(file, edit)
          if ("secret" in edit) ws.collect()
        } catch (error) {
          if (!feedback) throw error
          notes.push(error.message)
        }
      }
      if (step.run === "none" || (feedback && (step.join != null || step.run === "abort"))) continue
      if (!feedback && step.background) {
        await ws.command(step, step.run, true)
        continue
      }
      const before = counters(file)
      const { ran, applies } = await execute(ws, step, file, notes)
      outcome.applies += applies
      if (feedback) {
        const shown = entry(i + 1, step, ran, notes)
        if (step.run === "deploy") shown.applies = applies
        transcript.push(shown)
        continue
      }
      outcome.cuts += ran.result?.cuts?.length ?? 0
      const after = counters(file)
      const extra = {
        applies, rows: rows(root, step), samePlan: ws.samePlan(), live: after.live,
        mutations: after.mutations - before.mutations, effects: after.effects - before.effects,
      }
      notes.forEach(report)
      grade(step, ran, extra, loose).forEach(report)
      if (ran.exit !== "crash" && ran.result == null) report(`the command printed no JSON: ${ran.stdout}${ran.stderr}`)
    }
  } catch (error) {
    problems.push(`${label}: ${error.message}`)
  } finally {
    await ws.cleanup(problems)
    server.close()
    problems.push(...server.errors)
  }
}
