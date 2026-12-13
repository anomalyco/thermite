// A second, independent comparison for --real --rust. Nothing here changes a strict result.
// Work on the unmasked JSON: an id is evidence only if its local preimage checks out.
import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { join } from "node:path"

function canonical(x) {
  if (Array.isArray(x)) return "[" + x.map(canonical).join(",") + "]"
  if (x === null || typeof x !== "object") return JSON.stringify(x)
  return "{" + Object.keys(x).sort().map(k => JSON.stringify(k) + ":" + canonical(x[k])).join(",") + "}"
}
export const digest = x => "sha256:" + createHash("sha256").update(canonical(x)).digest("hex")
const check = (ok, message) => { if (!ok) throw new Error(message) }
const stateFile = path => path.startsWith(".thermite/state/") && path.endsWith(".json")

// The fake assigns ids in arrival order. Name each allocation by the cloud's actual
// account/region/type/physical key, including references in other rows and outputs.
// Keep a single substitution table through recovery, so reassignments are observable.
function identities(records, initial) {
  const names = new Map()
  const values = new Map()
  function bind(value, label) {
    check(!values.has(label) || values.get(label) === value, "generated identity changed")
    values.set(label, value)
    check(!names.has(value) || names.get(value) === label, "ambiguous generated identity")
    names.set(value, label)
  }
  const seeded = JSON.parse(initial["fake-cloud.json"] ?? "null")?.resources ?? {}
  for (const { after } of records) {
    const cloud = JSON.parse(after["fake-cloud.json"] ?? "null")
    for (const [key, row] of Object.entries(cloud?.resources ?? {})) {
      const prefix = row.type.split(".").at(-1).toLowerCase() + "-"
      if (seeded[key]?.id === row.id || !row.id.startsWith(prefix)) continue
      const suffix = row.id.slice(prefix.length)
      if (/^[0-9a-z]{6}$/.test(suffix) && parseInt(suffix, 36) > 0 && parseInt(suffix, 36) <= cloud.seq) bind(row.id, `<allocation:${key}>`)
    }
    for (const [path, text] of Object.entries(after)) {
      if (!stateFile(path)) continue
      for (const row of Object.values(JSON.parse(text).rows)) {
        if (!row.type.startsWith("random.")) continue
        function leaves(value, field) {
          if (typeof value === "string" && value.length >= 6) {
            bind(value, `<random:${path}:${row.key}:${field}>`)
            bind(digest(value), `<pin:${path}:${row.key}:${field}>`)
          } else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) leaves(v, field + "." + k)
        }
        leaves(row.outputs, "outputs")
      }
    }
  }
  const pattern = [...names.keys()].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")
  const re = pattern && new RegExp(pattern, "g")
  // Read keys and pins also depend on allocated ids. Derive their replacements
  // only from the private record that proves the original key and hash.
  const hashes = new Map()
  const transform = (x, keys = new Map()) => {
    if (typeof x === "string") return hashes.get(x) ?? (re ? x.replace(re, s => names.get(s)) : x)
    if (Array.isArray(x)) return x.map(v => transform(v, keys))
    if (!x || typeof x !== "object") return x
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [keys.get(k) ?? k, transform(v, keys)]))
  }
  const readKeys = new Map()
  const readKey = ({ type, instance, args }) => type + "#" + digest({ instance, args }).slice(7, 15)
  for (const { after } of records) {
    for (const [file, text] of Object.entries(after)) {
      if (!file.startsWith(".thermite/plans/") || text === initial[file]) continue
      for (const [key, read] of Object.entries(JSON.parse(text).$reads ?? {})) {
        const resolved = transform(read)
        if (readKey(read) === key) readKeys.set(key, readKey(resolved))
        if (digest(read.value) === read.hash) hashes.set(read.hash, digest(resolved.value))
      }
    }
  }
  return x => transform(x, readKeys)
}

// Destroy doesn't save a plan. Its digest covers delete_marker(row).to_json() in key order.
export function destroyPlan(state) {
  const destroy = Object.keys(state.rows).sort().map(k => {
    const { key, type, instance, ctx, physical, protect, retain } = state.rows[k]
    const change = { key, type, component: "", id: "", actions: ["delete"], instance, ctx, physical, deps: [] }
    if (protect || retain) change.options = { ...(protect && { protect }), ...(retain && { retain }) }
    return change
  })
  return { destroy, serial: state.serial }
}

function observations({ initial, records, cwd, killed }) {
  const normalize = identities(records, initial)
  const ids = new Map()
  const checkpoints = new Map()
  const runs = new Map()
  const nonces = new Map()
  let before = initial
  const at = (path, serial) => checkpoints.get(path + ":" + serial) ?? serial
  const ref = id => ids.get(id) ?? id
  return records.map(({ after, args, one }, i) => {
    const stage = args.includes("--stage") ? args[args.indexOf("--stage") + 1] : "dev"
    const stack = join(cwd ?? ".", args.includes("--dir") ? args[args.indexOf("--dir") + 1] : ".")
    const path = `.thermite/state/${stack === "." ? "_root" : stack}/${stage}.json`
    const planFile = id => `.thermite/plans/${stack === "." ? "_root" : stack}/${stage}/${id.replace(":", "-")}.json`
    const prev = JSON.parse(before[path] ?? "null")
    const state = JSON.parse(after[path] ?? "null")
    const changed = before[path] !== after[path]
    const quiet = killed && i === 0
    check(quiet ? one.code === "SIGKILL" : Number.isInteger(one.code) && one.code >= 0, `command ${i}: invalid termination`)
    if (changed) {
      check(state && prev && Number.isSafeInteger(state.serial) && state.serial > prev.serial, `${path}: invalid serial transition`)
      checkpoints.set(path + ":" + state.serial, `after ${i}`)
    }
    const backupSerial = JSON.parse(after[path + ".bak"] ?? "null")?.serial
    if (quiet) {
      const lock = JSON.parse(after[path.replace(/\.json$/, ".lock")] ?? "null")
      const owner = args[0] === "destroy"
        ? Object.values(state.rows).some(r => r.pending?.run === lock?.holder)
        : lock?.holder === state.run?.id
      check(owner && lock?.holder.startsWith("run-" + lock.pid + "-") && Number.isSafeInteger(lock.expires), "invalid crash lock")
      runs.set(lock.holder, `run ${i}`)
    }
    if (args[0] === "destroy" && prev) {
      const body = destroyPlan(prev)
      ids.set(digest(body), digest({ ...body, serial: at(path, prev.serial) }))
    }

    // Hash the original public plan first (the private $reads field is appended
    // later). Only then derive a comparable id from its semantic preimage.
    const plans = {}
    for (const [file, text] of Object.entries(after)) {
      if (!file.startsWith(".thermite/plans/") || text === before[file]) continue
      const { plan, $reads, ...body } = JSON.parse(text)
      check(file === planFile(plan) && digest(body) === plan, `command ${i}: invalid plan digest`)
      const next = state?.run?.outcome === "incomplete" && body.base.serial === backupSerial
      check(body.stack === stack && body.stage === stage && (next || body.base.serial === prev?.serial), `command ${i}: invalid plan base`)
      body.base.serial = next ? "before incomplete " + i : at(path, body.base.serial)
      const id = digest(normalize(body))
      ids.set(plan, id)
      plans[id] = { ...body, $reads }
    }

    const saved = {}
    for (const [file, text] of Object.entries(after)) {
      if (!file.startsWith(".thermite/state/")) continue
      if (!stateFile(file)) {
        if (quiet && file === path.replace(/\.json$/, ".lock")) continue
        if (!file.endsWith(".json.bak")) saved[file] = text
        continue
      }
      const current = JSON.parse(text)
      const backup = JSON.parse(after[file + ".bak"] ?? "null")
      check(Number.isSafeInteger(current.serial) && current.serial >= 1, `${file}: invalid state serial`)
      if (current.serial > 1 || backup) {
        check(backup?.serial === current.serial - 1 && ["project", "stack", "stage"].every(k => current[k] === backup[k]), `${file}: invalid backup`)
      }
      if (changed && file === path && current.serial === prev.serial + 1) {
        check(isDeepStrictEqual(backup, prev), `${file}: backup does not match previous state`)
      }
      if (changed && file === path && current.run?.id && current.run.id !== prev.run?.id) {
        const resumed = args.includes("--plan") && prev.run?.plan === current.run.plan
        check(current.run.base === (resumed ? prev.run.base : prev.serial), `${file}: invalid run base`)
        check(after[planFile(current.run.plan)], `${file}: missing run plan`)
        runs.set(current.run.id, `run ${i}`)
      }
      for (const row of [current, backup]) {
        if (!row) continue
        row.serial = row === current ? at(file, row.serial) : "previous"
        for (const [key, resource] of Object.entries(row.rows)) {
          const pending = resource.pending
          if (!pending) continue
          pending.plan = ref(pending.plan)
          pending.run = runs.get(pending.run) ?? pending.run
          if (pending.nonce && /^[0-9a-f-]{36}$/.test(pending.nonce)) {
            if (!nonces.has(pending.nonce)) nonces.set(pending.nonce, [file, key, i, row.serial])
            pending.nonce = nonces.get(pending.nonce)
          }
        }
        if (row.run) {
          row.run.id = runs.get(row.run.id) ?? row.run.id
          row.run.plan = ref(row.run.plan)
          row.run.base = at(file, row.run.base)
        }
      }
      saved[file] = current
      saved[file + ".bak"] = backup
    }

    function event(o) {
      if (o.outcome || (args[0] === "refresh" && Object.hasOwn(o, "serial"))) {
        check(Number.isSafeInteger(o.serial) && o.serial === state?.serial, `command ${i}: outcome serial does not match ${path}`)
        o.serial = at(path, o.serial)
      }
      if (o.outcome) {
        for (const k of ["applied", "failed", "blocked"]) o[k]?.sort((a, b) => a.key.localeCompare(b.key))
        if (typeof o.rounds === "number") o.rounds = "<rounds>"
        if (o.next?.plan) {
          check(ids.has(o.next.plan), `command ${i}: unknown next plan`)
          o.next.plan = ref(o.next.plan)
        }
      }
      if (o.base && o.plan) {
        const { $reads, ...publicPlan } = JSON.parse(after[planFile(o.plan)] ?? "{}")
        check(isDeepStrictEqual(o, publicPlan), `command ${i}: printed plan differs from saved plan`)
        check(o.base.serial === state?.serial, `command ${i}: printed plan serial does not match ${path}`)
        o.base.serial = at(path, o.base.serial)
      }
      if (o.plan && (o.event === "plan" || o.outcome || o.base)) {
        const savedPlan = after[planFile(o.plan)]
        check(args[0] === "destroy" ? ids.has(o.plan) : savedPlan, `command ${i}: unknown plan reference`)
        o.plan = ref(o.plan)
      }
      return o
    }
    let stdout = quiet ? "" : one.stdout
    if (stdout.startsWith("{")) {
      const lines = stdout.trim().split("\n")
      stdout = lines[0] === "{" ? event(JSON.parse(stdout)) : lines.map(line => canonical(normalize(event(JSON.parse(line))))).sort()
    } else if (!args.includes("--json")) {
      // Human progress lines can interleave just like the JSON events.
      stdout = stdout.split("\n").sort()
    }
    const cloud = JSON.parse(after["fake-cloud.json"] ?? "null")
    let mutations
    if (cloud) {
      // Independent resources may interleave. Retain order and multiplicity per
      // physical resource, and take a fresh observation after *every* command.
      mutations = Object.groupBy(cloud.log, e => canonical([e.account, e.region, e.type, e.physical]))
      delete cloud.log
    }
    before = after
    return normalize({ code: one.code, stderr: quiet ? "" : one.stderr, stdout, saved, cloud, mutations, plans })
  })
}

// Report paths, never the values (which can include fake-cloud secrets).
function difference(a, b, path) {
  if (isDeepStrictEqual(a, b)) return
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = difference(a[k], b[k], path + (k.startsWith(".") ? "/" : ".") + k)
      if (found) return found
    }
  }
  return path
}

export function compareOutcomes(rust, blood) {
  const sides = []
  for (const [name, trace] of [["rust", rust], ["blood", blood]]) {
    try { sides.push(observations(trace)) }
    catch (error) { return `${name}: ${error instanceof SyntaxError ? "invalid JSON" : error.message}` }
  }
  const [a, b] = sides
  if (a.length !== b.length || !a.length) return "incomplete command trace"
  const diffs = []
  for (const [i, step] of a.entries()) {
    const phase = rust.killed && i === 0 ? "kill" : `${i} ${rust.records[i].args[0]}`
    const fields = []
    for (const k of Object.keys(step)) {
      const found = difference(step[k], b[i]?.[k], k)
      if (found) fields.push(found)
    }
    if (fields.length) diffs.push(`${phase}: ${fields.join(", ")}`)
  }
  return diffs.join("; ")
}
