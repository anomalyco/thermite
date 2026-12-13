// github.ActionsVariable: a variable of a repository's Actions workflows. A variable is no secret: GitHub shows
// its value to everyone who can read the repository's settings.

import { coded } from "./api.js"
import { declaredBy } from "./shape.js"
import { held, home, homeOfRow } from "./held.js"

const pathOf = (api, repo, name) => repo.at("/actions/variables" + (name === undefined ? "" : "/" + api.segment(name)))

const outputs = (repo, variable) => ({ createdAt: variable.created_at ?? null, repositoryId: repo.id })

// Observe, then ensure (D23). A create and an update answer with nothing, so the variable is read afterwards.
async function apply(api, input) {
  const { op, props, physical, recovering } = input
  const name = op === "update" ? held(physical)[1] : props.name
  const repo = await home(api, input, "the variable " + name)
  const live = await api.request("GET", pathOf(api, repo, name), { missing: true })
  if (op === "update" && live === null) {
    throw coded("E_RESOURCE_GONE", "the variable " + name + " of " + repo.name + " that this update expects no longer exists")
  }
  if (op === "create" && live !== null && !recovering) {
    throw coded(
      "E_OWNED",
      "the repository " + repo.name + " already has a variable named " + name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + repo.name + "/" + name + "\", or give this variable another name",
    )
  }
  // A variable that holds what the program declares is left as it is: one whose repository was renamed.
  if (live !== null && live.value === props.value) return { physical: repo.name + "/" + name, outputs: outputs(repo, live) }
  if (live === null) await api.request("POST", pathOf(api, repo), { json: { name, value: props.value } })
  else await api.request("PATCH", pathOf(api, repo, name), { json: { name, value: props.value } })
  const variable = await api.request("GET", pathOf(api, repo, name))
  return { physical: repo.name + "/" + name, outputs: outputs(repo, variable) }
}

async function read(api, input) {
  const [named, name] = held(input.physical)
  const repo = await homeOfRow(api, input.row, input.physical)
  if (repo === null) return null
  const variable = await api.request("GET", pathOf(api, repo, name), { missing: true })
  if (variable === null) return null
  // GitHub keeps a variable's name in capitals, whatever it was given: the name is the one the stack knows it by.
  // The repository is the one the variable is in, under the name the program has for it.
  const props = { repository: declaredBy(input).repository ?? named, name, value: variable.value }
  return { physical: input.physical, props, outputs: outputs(repo, variable) }
}

async function destroy(api, { physical, row }) {
  const repo = await homeOfRow(api, row, physical)
  if (repo === null) return
  await api.request("DELETE", pathOf(api, repo, held(physical)[1]), { missing: true })
}

export const variable = { apply, read, destroy }