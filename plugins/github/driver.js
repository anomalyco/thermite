// The github plugin's driver: asynchronous JavaScript over the standard library, and all the plugin knows about
// GitHub's API. The engine calls apply to create or update a resource, read for refresh and adopt, destroy to
// delete one, query for a read of the program's, and callerIdentity to learn where a credential lands.
//
// Every change observes what is live and then ensures it (D23): a create that already happened is found and not
// repeated, something that exists and isn't this stack's is left alone (E_OWNED), and an update whose resource is
// gone says so (E_RESOURCE_GONE).

import { coded, connect } from "./lib/api.js"
import { file } from "./lib/file.js"
import { generic } from "./lib/generic.js"
import { label } from "./lib/label.js"
import { query as generatedRead } from "./lib/reads.js"
import { repository, repositoryByName } from "./lib/repository.js"
import { variable } from "./lib/variable.js"

const TYPES = {
  "github.Repository": repository,
  "github.Label": label,
  "github.File": file,
  "github.ActionsVariable": variable,
}

const user = (found) => ({ login: found.login, id: found.id, name: found.name ?? null, type: found.type ?? "User", htmlUrl: found.html_url ?? null })

const READS = {
  // Who the credential in use is.
  "github.getUser": async (api) => user(await api.request("GET", "/user")),
  "github.getRepository": repositoryByName,
  "github.findRepository": repositoryByName,
}

// How often a change is tried when GitHub fails to answer it, and the wait before the second try, which grows
// with every try after.
const MAX_TRIES = 3
const TRY_AGAIN_MS = 500

// A type written by hand has its own file in lib/. A type the factory generated (scripts/factory) has its data in
// types.json, and lib/generic.js works from it.
function typeOf(input) {
  const type = TYPES[input.type] ?? (input.def?.driver?.generic === true ? generic : undefined)
  if (type === undefined) throw new Error("the github plugin's driver has no type " + input.type)
  return type
}

// A request that makes something is not sent twice: when GitHub fails to answer it, nothing says whether it was
// taken. The change is tried again from its look instead, so that what the first try made is found, and taken
// as this stack's (D23).
export async function apply(input) {
  const type = typeOf(input)
  for (let attempt = 1; ; attempt++) {
    try {
      return await type.apply(connect(input.config), attempt === 1 ? input : { ...input, recovering: true })
    } catch (error) {
      if (error.tag !== "github.Unavailable" || attempt === MAX_TRIES) throw error
      await time.sleep(TRY_AGAIN_MS * attempt)
    }
  }
}

export async function read(input) {
  return typeOf(input).read(connect(input.config), input)
}

export async function destroy(input) {
  return typeOf(input).destroy(connect(input.config), input)
}

// Every read of the plugin. A read that finds nothing resolves with null: the engine makes that an error for a
// get* and the answer for a find*.
export async function query(input) {
  const read = READS[input.read]
  if (read !== undefined) return read(connect(input.config), input.args ?? {})
  // A read the factory generated (scripts/factory) has its data in types.json, and lib/reads.js works from it.
  if (input.def?.driver?.generic === true) return generatedRead(connect(input.config), input)
  throw new Error("the github plugin's driver has no read " + input.read)
}

// Who the credential in use is, and which owner it lands in: the user it belongs to, or an organization the
// instance names and that user is a member of. An instance that names no owner gets the user (D12).
export async function callerIdentity({ config }) {
  const api = connect(config)
  let found
  try {
    found = await api.request("GET", "/user")
  } catch (error) {
    if (error.tag !== "github.Unauthorized" && error.tag !== "github.Forbidden") throw error
    throw coded(
      "E_CREDENTIALS_REJECTED",
      "GitHub refused the token from " + api.via + ": " + error.message,
      "use a token that is valid, as with GITHUB_TOKEN=$(gh auth token), and put it where " + api.via + " takes it from",
    )
  }
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase()
  const tried = [{ step: api.via, outcome: config.owner === undefined || same(config.owner, found.login) ? "reaches" : "elsewhere", detail: "user " + found.login }]
  let login = found.login
  if (config.owner !== undefined && same(config.owner, found.login)) {
    // GitHub takes a name in any case. The owner is the one the program wrote.
    login = config.owner
  } else if (config.owner !== undefined) {
    // An organization is reached by a token of one of its members.
    let membership = null
    try {
      membership = await api.request("GET", "/user/memberships/orgs/" + api.segment(config.owner), { missing: true })
    } catch (error) {
      if (error.tag !== "github.Forbidden") throw error
    }
    const member = membership !== null && membership.state === "active"
    tried.push({ step: api.via, outcome: member ? "reaches" : "elsewhere", detail: "organization " + config.owner })
    if (member) login = config.owner
  }
  return { login, principal: found.login, via: api.via, tried }
}
