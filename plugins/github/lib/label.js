// github.Label: a label of a repository's issues and pull requests.

import { coded } from "./api.js"
import { declaredBy } from "./shape.js"
import { held, home, homeOfRow } from "./held.js"

const pathOf = (api, repo, name) => repo.at("/labels" + (name === undefined ? "" : "/" + api.segment(name)))

const outputs = (repo, label) => ({ id: label.id, repositoryId: repo.id })

const body = (props) => ({ color: props.color, description: props.description ?? "" })

// Whether a label that is live is what a declaration says.
const same = (label, props) => label.name === props.name && label.color === props.color && (label.description ?? "") === (props.description ?? "")

// Observe, then ensure (D23).
async function apply(api, input) {
  const { op, props, physical, recovering } = input
  const repo = await home(api, input, "the label " + props.name)
  if (op === "update") {
    const name = held(physical)[1]
    const live = await api.request("GET", pathOf(api, repo, name), { missing: true })
    if (live === null) throw coded("E_RESOURCE_GONE", "the label " + name + " of " + repo.name + " that this update expects no longer exists")
    // A label whose repository was renamed is what it was: nothing is sent.
    const label = same(live, props) ? live : await api.request("PATCH", pathOf(api, repo, name), { json: { new_name: props.name, ...body(props) } })
    return { physical: repo.name + "/" + label.name, outputs: outputs(repo, label) }
  }
  const live = await api.request("GET", pathOf(api, repo, props.name), { missing: true })
  if (live !== null && !recovering) {
    throw coded(
      "E_OWNED",
      "the repository " + repo.name + " already has a label named " + props.name + ", and this stack didn't make it: a new repository comes with some",
      "adopt it with the option adopt: \"" + repo.name + "/" + props.name + "\", or give this label another name",
    )
  }
  const label =
    live === null
      ? await api.request("POST", pathOf(api, repo), { json: { name: props.name, ...body(props) } })
      : await api.request("PATCH", pathOf(api, repo, props.name), { json: body(props) })
  return { physical: repo.name + "/" + label.name, outputs: outputs(repo, label) }
}

async function read(api, input) {
  const [named, name] = held(input.physical)
  const repo = await homeOfRow(api, input.row, input.physical)
  if (repo === null) return null
  const label = await api.request("GET", pathOf(api, repo, name), { missing: true })
  if (label === null) return null
  // The repository is the one the label is in, under the name the program has for it: what a repository is called
  // is the repository's to say.
  const props = { repository: declaredBy(input).repository ?? named, name: label.name, color: label.color, description: label.description ?? "" }
  return { physical: input.physical, props, outputs: outputs(repo, label) }
}

async function destroy(api, { physical, row }) {
  const repo = await homeOfRow(api, row, physical)
  if (repo === null) return
  await api.request("DELETE", pathOf(api, repo, held(physical)[1]), { missing: true })
}

export const label = { apply, read, destroy }