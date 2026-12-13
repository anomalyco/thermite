#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { runScenario } from "./scenario.mjs"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const string = { type: "string" }
const flag = { type: "boolean" }
const { values, positionals } = parseArgs({
  options: { bin: string, work: string, scenarios: string, results: string, feedback: flag, "loose-lines": flag, only: string },
  allowPositionals: true,
})
if (positionals.length > 1 || (positionals.length && values.only)) throw new Error("provide one case filter")
const filter = values.only ?? positionals[0]
const options = {
  bin: realpathSync(values.bin ?? join(repo, "blood/out/thermite")),
  scenarios: resolve(values.scenarios ?? join(repo, "scenarios")),
  work: resolve(values.work ?? join(repo, "target/scenarios")),
  feedback: values.feedback,
  loose: values["loose-lines"],
}

function folders(root) {
  const found = []
  for (const item of readdirSync(root, { withFileTypes: true })) {
    if (!item.isDirectory() || item.name === "plugins") continue
    const folder = join(root, item.name)
    if (existsSync(join(folder, "scenario.json"))) found.push(folder)
    else found.push(...folders(folder))
  }
  return found
}

function table(rows) {
  let text = "| # | Scenario | Result | Applies | Notes |\n|---|---|---|---|---|\n"
  for (const row of rows) {
    const verdict = { "out-of-v1": "*out of v1*", "design-gap": "**design gap**", "engine-gap": "*engine gap*" }
    const result = row.problems.length ? "**RUN FAILED**" : verdict[row.verdict] ?? row.verdict
    const issues = row.issues.length ? ` (${row.issues.join(", ")})` : ""
    text += `| ${row.id} | ${row.title.replaceAll("|", "/")} | ${result} | ${row.applies} | ${row.notes.replaceAll("|", "/").replaceAll("\n", " ")}${issues} |\n`
  }
  return text
}

function update(path, summary, cases, checks) {
  let text = readFileSync(path, "utf8")
  function replace(section, body) {
    const start = `<!-- ${section}:start -->`
    const end = `<!-- ${section}:end -->`
    const from = text.indexOf(start)
    const to = text.indexOf(end)
    if (from < 0 || to < from) throw new Error(`${path} has no ${section} markers`)
    text = text.slice(0, from + start.length) + "\n" + body + text.slice(to)
  }
  const { scenarios, passes, outOfV1, designGaps, engineGaps } = summary
  replace("table", `${scenarios} scenarios: **${passes} pass**, **${outOfV1} out of v1**, **${designGaps} design gaps**, **${engineGaps} engine gaps**.\n\n` + table(cases))
  if (text.includes("<!-- checks:start -->")) replace("checks", table(checks))
  writeFileSync(path, text)
}

const outcomes = []
const ids = new Set()
mkdirSync(options.work, { recursive: true })
for (const folder of folders(options.scenarios).sort()) {
  const name = relative(options.scenarios, folder)
  const scenario = JSON.parse(readFileSync(join(folder, "scenario.json")))
  const { id, title, source, verdict, notes, issues = [] } = scenario
  if (filter && !name.includes(filter) && id !== filter) continue
  if (!/^[\w][\w.-]*$/.test(id) || ids.has(id)) throw new Error(`invalid or duplicate scenario id in ${name}`)
  ids.add(id)
  const item = { id, title, source, verdict, notes, issues, applies: 0, cuts: 0, problems: [], transcript: [] }
  const since = performance.now()
  try {
    await runScenario(scenario, folder, options, item)
  } catch (error) {
    item.problems.push(error.message)
  }
  item.millis = Math.floor(performance.now() - since)
  outcomes.push(item)
  const status = item.problems.length ? "FAIL" : "ok  "
  console.log(`${status} ${id.padEnd(8)} ${verdict.padEnd(14)} ${String(scenario.steps.length).padStart(3)} steps ${String(item.applies).padStart(2)} applies ${String(item.millis).padStart(6)} ms  ${name}`)
  for (const problem of item.problems) console.log("       " + problem)
}
if (!outcomes.length) throw new Error(`no scenarios matched ${filter ?? options.scenarios}`)

function save(name, data) {
  writeFileSync(join(options.work, name), JSON.stringify(data, null, 2))
}

if (options.feedback) {
  save("feedback.json", Object.fromEntries(outcomes.map(row => [row.id, { steps: row.transcript, problems: row.problems }])))
} else {
  const checks = outcomes.filter(item => item.id.startsWith("00-"))
  const cases = outcomes.filter(item => !item.id.startsWith("00-"))
  const count = verdict => cases.filter(item => item.verdict === verdict).length
  const failed = outcomes.filter(item => item.problems.length).length
  const held = checks.filter(item => !item.problems.length).length
  const summary = {
    scenarios: cases.length, passes: count("passes"), outOfV1: count("out-of-v1"),
    designGaps: count("design-gap"), engineGaps: count("engine-gap"),
    modelChecks: checks.length, runFailures: failed,
    results: [...checks, ...cases].map(({ notes, transcript, ...result }) => result),
  }
  save("results.json", summary)
  console.log(`\n${cases.length} scenarios: ${summary.passes} pass, ${summary.outOfV1} out of v1, ${summary.designGaps} design gaps, ${summary.engineGaps} engine gaps; ${checks.length} model checks: ${held} hold; ${failed} did not run as specified`)
  if (values.results) update(resolve(repo, values.results), summary, cases, checks)
  if (failed) process.exitCode = 1
}
