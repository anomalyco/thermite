// The historical goldens deliberately omit project IDs and keys. A fresh setup therefore
// changes plan hashes, generated values and the number of grouped journal writes. Establish
// their provenance before comparing the two transcripts, including repeated references.
import assert from "node:assert/strict"
import { join } from "node:path"
import { digest, destroyPlan } from "./outcomes.mjs"

export function example(c) {
  return ["apply", "destroy", "refresh", "plan", "tape"].includes(c.area) || c.fixture === "project-applied"
}

function journal(cwd, args) {
  const stack = join(cwd ?? ".", args.includes("--dir") ? args[args.indexOf("--dir") + 1] : ".")
  const stage = args.includes("--stage") ? args[args.indexOf("--stage") + 1] : "dev"
  return ".thermite/state/" + (stack === "." ? "_root" : stack) + "/" + stage + ".json"
}

function evidence({ initial, records, cwd }) {
  const plans = new Set()
  const generated = new Set()
  const serials = new Set()
  let before = initial
  for (const snapshot of [initial, ...records.map(r => r.after)]) {
    for (const [file, text] of Object.entries(snapshot)) {
      if (!text || !file.endsWith(".json")) continue
      if (file.startsWith(".thermite/plans/")) {
        const { plan, $reads, ...body } = JSON.parse(text)
        assert.equal(digest(body), plan, file)
        assert.ok(file.endsWith("/" + plan.replace(":", "-") + ".json"))
        plans.add(plan)
      }
      if (!file.startsWith(".thermite/state/")) continue
      const state = JSON.parse(text)
      for (const row of Object.values(state.rows)) {
        if (row.type === "random.Id") {
          const { hex, base64url } = row.outputs
          assert.equal(Buffer.from(hex, "hex").toString("base64url"), base64url)
          for (const value of [hex, base64url, row.physical, digest(hex)]) generated.add(value)
        }
        if (row.type === "random.Password") generated.add(row.outputs.result.fingerprint)
      }
    }
  }
  for (const { args, one, after } of records) {
    const file = journal(cwd, args)
    const prev = JSON.parse(before[file] ?? "null")
    const state = JSON.parse(after[file] ?? "null")
    if (args[0] === "destroy" && prev) plans.add(digest(destroyPlan(prev)))
    if (args[0] === "plan" && args.includes("--json")) {
      const { plan, ...body } = JSON.parse(one.stdout)
      if (plan) {
        assert.equal(digest(body), plan, "printed plan digest")
        assert.ok(plans.has(plan), "printed plan missing on disk")
        for (const [key, data] of Object.entries(body.pins.secrets)) {
          if (data.pin?.fingerprint === undefined) continue
          if (key.startsWith("out:random.Password:")) {
            const row = prev.rows[key.slice(4, -".result".length)]
            assert.equal(data.pin.fingerprint, row.outputs.result.fingerprint, key)
          }
          if (key === "stack:shared@dev.token") {
            const shared = JSON.parse(before[".thermite/state/shared/dev.json"])
            assert.equal(data.pin.fingerprint, shared.outputs.token.fingerprint, key)
            assert.equal(body.pins.outputs["shared@dev"].deployment, digest(shared.outputs.deployment))
          }
        }
      }
    }
    if (state && prev) {
      if (state.serial !== prev.serial) {
        assert.ok(state.serial > prev.serial)
        assert.equal(JSON.parse(after[file + ".bak"]).serial, state.serial - 1)
      }
      for (const match of one.stdout.matchAll(/"serial": *(\d+)/g)) {
        const serial = Number(match[1])
        assert.equal(serial, args[0] === "plan" ? prev.serial : state.serial, args.join(" "))
        serials.add(file + ":" + match[1])
      }
    }
    before = after
  }
  return { plans, generated, serials }
}

function normalize(result, proof, c, journals) {
  const seen = new Map()
  function token(value, kind, source) {
    if (proof && !proof[source].has(value)) return value
    if (!seen.has(value)) seen.set(value, "<" + kind + ":" + seen.size + ">")
    return seen.get(value)
  }
  function text(s, file) {
    if (!s) return s
    s = s.replace(/("plan": *"|^plan:? |--plan )(sha256:[0-9a-f]{64})/gm,
      (_, prefix, id) => prefix + token(id, "plan", "plans"))
    s = s.replace(/fp:[0-9a-f]{12}|fixture-project-applied-dev-id-[0-9a-f]{6}/g, v => token(v, "generated", "generated"))
    s = s.replace(/("deployment": ")(sha256:[0-9a-f]{64})/g, (_, p, v) => p + token(v, "deployment", "generated"))
    s = s.replace(/(DEPLOYMENT=|hello, |hello from dev, |"(?:pet|id|hex)": ")([0-9a-f]{8})\b/g,
      (_, p, v) => p + token(v, "hex", "generated"))
    s = s.replace(/("base64url": ")([a-zA-Z0-9_-]{6})"/g, (_, p, v) => p + token(v, "base64", "generated") + '"')
    if (/services|stacks|apply-commands|edited/.test(c.fixture)) {
      s = s.split("\n").map(line => {
        if (!line.startsWith('{"outcome"')) return line
        const outcome = JSON.parse(line)
        // The services can finish in either order, but each file needs its own password
        // and the check needs both files. Destroy has the opposite order.
        if (c.fixture.startsWith("example-services") && outcome.applied.length) {
          const keys = outcome.applied.map(entry => entry.key)
          if (c.area === "destroy") keys.reverse()
          for (const service of ["api", "worker"]) {
            const password = keys.indexOf("random.Password:" + service + "/db")
            const file = keys.indexOf("file.File:" + service + "/env")
            assert.ok(password >= 0 && password < file && file < keys.indexOf("command.Command:check"), keys.join(", "))
          }
        }
        if (c.unordered) {
          for (const field of ["applied", "failed", "blocked"]) {
            outcome[field].sort((a, b) => a.key.localeCompare(b.key))
          }
          line = JSON.stringify(outcome)
        }
        if (outcome.rounds === undefined) return line
        // Independent creates can land in one pass instead of one pass each.
        const finished = outcome.applied.length + outcome.failed.length
        if (finished < 2) return line
        assert.ok(Number.isInteger(outcome.rounds) && outcome.rounds >= 2 && outcome.rounds <= finished + 1)
        return line.replace(/"rounds":\d+/, '"rounds":<passes>')
      }).join("\n")
      // Two stacks can independently reach the same serial. Compare references per journal.
      let step = 0
      s = s.replace(/^--- .*|("serial": *)(\d+)/gm, (match, prefix, value) => {
        if (!prefix) { step++; return match }
        if (value === "1") return match
        return prefix + token((file ?? journals[step]) + ":" + value, "journal", "serials")
      })
    }
    return s
  }
  result.stdout = text(result.stdout)
  for (const path of Object.keys(result.files)) result.files[path] = text(result.files[path], path)
}

export function compareExample(c, got, want) {
  const proof = evidence(got.trace)
  const journals = got.trace.records.map(r => journal(c.cwd, r.args))
  normalize(got, proof, c, journals)
  normalize(want, null, c, journals)
  delete got.trace
}
