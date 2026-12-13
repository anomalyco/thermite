// cloudflare.rulesets.Ruleset: the rules of one phase of a zone, which is what its redirects, its rewrites and
// its cache rules are. A zone has one such ruleset per phase, the phase's entry point.

import { coded } from "./api.js"
import { camel, declaredBy, like, snake } from "./shape.js"
import { inZone, zoneIfThere, zoneOf, zoneParts } from "./zones.js"

const entryPath = (zoneId, phase) => "/zones/" + zoneId + "/rulesets/phases/" + encodeURIComponent(phase) + "/entrypoint"

// The name a ruleset gets when the program gives none: the one Cloudflare's dashboard gives it.
const UNNAMED = "default"

// A rule as the API takes it, and as a program writes it. Only a rule's own fields are respelled: what is in
// them, an action's parameters, is the API's and goes on as it is.
function respelled(rule, spell) {
  const out = {}
  for (const [field, value] of Object.entries(rule)) out[spell(field)] = value
  return out
}

function body(props, live) {
  return {
    name: props.name ?? (live === null ? UNNAMED : live.name),
    description: props.description ?? "",
    rules: props.rules.map((rule) => respelled(rule, snake)),
  }
}

// Observe, then ensure (D23). Writing a phase's rules replaces the ones that are there, so a create looks first:
// rules somebody else made are not this stack's to replace.
async function apply(api, { op, props, recovering }) {
  const zone = await zoneOf(api, props.zoneId)
  const path = entryPath(zone.id, props.phase)
  // 404, with the code 10003, is a phase that has no ruleset yet.
  const live = await api.request("GET", path, { missing: true })
  if (op === "update" && live === null) {
    throw coded("E_RESOURCE_GONE", "the " + props.phase + " ruleset of " + zone.name + " that this update expects no longer exists")
  }
  const rules = live === null ? [] : live.rules ?? []
  if (op === "create" && rules.length > 0 && !recovering) {
    throw coded(
      "E_OWNED",
      "the zone " + zone.name + " already has " + rules.length + " rule" + (rules.length === 1 ? "" : "s") + " in the phase " + props.phase + ", and this stack didn't make them",
      "adopt the ruleset with the option adopt: \"" + inZone(zone.id, props.phase) + "\", and declare the rules it has",
    )
  }
  const ruleset = await api.request("PUT", path, { json: body(props, live) })
  return { physical: inZone(zone.id, props.phase), outputs: { id: ruleset.id } }
}

// What is live, with every rule cut to the fields the program declares: the API adds an ID, a version and a
// reference to each rule, and says that it is enabled.
async function read(api, input) {
  const [zoneId, phase] = zoneParts(input.physical, "a ruleset")
  if ((await zoneIfThere(api, zoneId)) === null) return null
  const live = await api.request("GET", entryPath(zoneId, phase), { missing: true })
  if (live === null) return null
  const declared = declaredBy(input)
  const rules = (live.rules ?? []).map((rule) => respelled(rule, camel))
  const props = {
    zoneId,
    phase,
    name: live.name ?? null,
    description: live.description ?? "",
    rules: declared.rules === undefined ? rules : like(declared.rules, rules),
  }
  return { physical: input.physical, props, outputs: { id: live.id } }
}

// Deleting the ruleset leaves the phase without rules.
async function destroy(api, { physical }) {
  const [zoneId, phase] = zoneParts(physical, "a ruleset")
  if ((await zoneIfThere(api, zoneId)) === null) return
  const live = await api.request("GET", entryPath(zoneId, phase), { missing: true })
  if (live === null) return
  await api.request("DELETE", "/zones/" + zoneId + "/rulesets/" + live.id, { missing: true })
}

export const ruleset = { apply, read, destroy }