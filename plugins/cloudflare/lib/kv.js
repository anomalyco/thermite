// cloudflare.kv.Namespace: a Workers KV namespace.

import { coded } from "./api.js"
import { FIELDS } from "./spec.js"

const WIRE = FIELDS["cloudflare.kv.Namespace"]

// Two namespaces of an account can't have one title.
const CODES = { 10014: "cloudflare.kv.TitleTaken" }

const pathOf = (api, id) => api.inAccount("/storage/kv/namespaces" + (id === undefined ? "" : "/" + id))

function outputs(namespace) {
  const out = {}
  for (const [output, wire] of Object.entries(WIRE.outputs)) out[output] = namespace[wire] ?? null
  return out
}

// Observe, then ensure (D23). The API has no lookup by title, so a create reads the list: that is how a namespace
// an earlier run made is found again, and how one that somebody else made is left alone.
async function apply(api, { op, props, prior, physical, recovering }) {
  if (op === "update") {
    let live = await api.request("GET", pathOf(api, physical), { missing: true })
    if (live === null) throw coded("E_RESOURCE_GONE", "the KV namespace " + physical + " that this update expects no longer exists")
    // The title is the program's, or the one the namespace was made with: a namespace somebody renamed gets it back.
    const title = props.title ?? (prior === null ? undefined : prior.outputs.title)
    if (typeof title === "string" && live.title !== title) {
      live = { ...live, ...(await api.request("PUT", pathOf(api, physical), { json: { title }, codes: CODES })) }
    }
    return { physical, outputs: outputs(live) }
  }
  const title = props.title ?? physical
  const there = (await api.list(pathOf(api))).find((namespace) => namespace.title === title)
  if (there !== undefined && !recovering) {
    throw coded(
      "E_OWNED",
      "the account already has a KV namespace titled " + title + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + there.id + "\", or give this namespace another title",
    )
  }
  const namespace = there ?? (await api.request("POST", pathOf(api), { json: { title }, codes: CODES }))
  return { physical: namespace.id, outputs: outputs(namespace) }
}

async function read(api, { physical }) {
  const namespace = await api.request("GET", pathOf(api, physical), { missing: true })
  if (namespace === null) return null
  return { physical, props: { title: namespace.title }, outputs: outputs(namespace) }
}

// Deleting a namespace deletes every key in it.
async function destroy(api, { physical }) {
  await api.request("DELETE", pathOf(api, physical), { missing: true })
}

export const namespace = { apply, read, destroy }
