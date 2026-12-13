import { isDeepStrictEqual } from "node:util"

const sorted = list => [...list].sort()
const actions = value => typeof value === "string" ? [value] : value

// Compare the final document, earlier JSON events, and observations from outside the process.
export function grade(step, ran, extra, loose) {
  const { run, expect = {} } = step
  const json = ran.result ?? {}
  const wrong = []
  const place = at => loose && typeof at === "string" ? at.replace(/:[^:]*$/, "") : at
  function compare(name, want, got) {
    if (!isDeepStrictEqual(want, got)) wrong.push(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
  }
  for (const [name, want] of Object.entries(expect)) {
    switch (name) {
      case "exit":
        compare(name, String(want), ran.exit)
        break
      case "outcome": case "complete": case "wrote":
        compare(name, want, json[name])
        break
      case "summary":
        for (const [key, count] of Object.entries(want)) compare(`summary.${key}`, count, json.summary?.[key] ?? 0)
        break
      case "changes": case "changesInclude": case "deps": {
        const changes = json.changes ?? []
        if (name === "changes") compare(name, sorted(Object.keys(want)), sorted(changes.map(item => item.key)))
        for (const [key, value] of Object.entries(want)) {
          const change = changes.find(item => item.key === key)
          if (name === "deps") compare(`deps[${key}]`, sorted(value), change && sorted(change.deps ?? []))
          else compare(`changes[${key}]`, actions(value), change?.actions)
        }
        break
      }
      case "cut": {
        if (want === null) {
          compare("cuts", 0, json.cuts?.length ?? 0)
          break
        }
        const cut = json.cuts?.[0]
        if (!cut) wrong.push("expected a cut")
        for (const [field, value] of Object.entries(want)) {
          const got = cut?.[field]
          if (field === "previews") compare("cut.previews", value, got?.length ?? 0)
          else if (field === "undetermined") compare("cut.undetermined", sorted(value), sorted(got ?? []))
          else if (field === "at") compare("cut.at", place(value), place(got))
          else compare(`cut.${field}`, value, got)
        }
        break
      }
      case "diagnostics":
        compare(name, sorted(want), sorted(new Set((json.diagnostics ?? []).map(d => d.code))))
        break
      case "at":
        compare("diagnostics[0].at", place(want), place(json.diagnostics?.[0]?.at))
        break
      case "applied": case "blocked": case "deferred":
        compare(name, sorted(want), sorted((json[name] ?? []).map(item => item.key ?? item)))
        break
      case "failed": case "drift": {
        const field = name === "failed" ? "tag" : "status"
        compare(name, want, Object.fromEntries((json[name] ?? []).map(item => [item.key, item[field]])))
        break
      }
      case "outputs":
        for (const [key, value] of Object.entries(want)) {
          const got = json.outputs?.[key]
          const has = marker => Object.hasOwn(got ?? {}, marker)
          if (value === "$pending" || value === "$secret") {
            const markers = value === "$pending" ? [value] : [value, "$sealed", "$join"]
            if (!markers.some(has)) wrong.push(`outputs.${key}: expected a ${value} marker`)
          } else compare(`outputs.${key}`, value, got)
        }
        break
      case "pinning":
        compare(name, want, json.pinning?.length ?? 0)
        break
      case "next":
        compare(name, want, json.next != null)
        break
      case "events":
        for (const event of want) if (!ran.events.some(item => item.event === event)) wrong.push(`events: no ${event} event`)
        break
      case "includes": case "excludes":
        for (const text of want) compare(`output contains ${JSON.stringify(text)}`, name === "includes", ran.stdout.includes(text))
        break
      case "mutations": case "effects": case "live": case "rows": case "applies": case "samePlan":
        compare(name, want, extra[name])
        break
      default:
        wrong.push(`the runner doesn't know the expectation ${name}`)
    }
  }
  if ((run === "deploy" || run === "teardown") && !Object.hasOwn(expect, "outcome")) {
    compare(`${run} outcome`, "converged", json.outcome)
  }
  return wrong
}
