// The latitude plugin's driver: asynchronous JavaScript over the standard library, and all the plugin knows about
// Latitude.sh's API. The engine calls apply to create or update a resource, read for refresh and adopt, destroy to
// delete one, query for a read of the program's, and callerIdentity to learn which team a credential is of.
//
// Every type and every read is the factory's (scripts/factory, docs/factory.md), generated from Latitude.sh's API
// description: lib/generic.js runs each type from its data in types.json, and lib/reads.js each read. Every change
// observes what is live and then ensures it (D23).

import { coded, connect } from "./lib/api.js"
import { generic } from "./lib/generic.js"
import { query as generatedRead } from "./lib/reads.js"

function typeOf(input) {
  if (input.def?.driver?.generic !== true) throw new Error("the latitude plugin's driver has no type " + input.type)
  return generic
}

export async function apply(input) {
  return typeOf(input).apply(connect(input.config), input)
}

export async function read(input) {
  return typeOf(input).read(connect(input.config), input)
}

export async function destroy(input) {
  return typeOf(input).destroy(connect(input.config), input)
}

// Every read of the plugin. A read that finds nothing resolves with null: the engine makes that an error for a get*
// and the answer for a find*.
export async function query(input) {
  if (input.def?.driver?.generic !== true) throw new Error("the latitude plugin's driver has no read " + input.read)
  return generatedRead(connect(input.config), input)
}

// Who the credential in use is, and which team it lands in. An API key is of one team, so the team is the key's: an
// instance that names none gets it (D12), and one that names another is told so. A team is named by its slug.
export async function callerIdentity({ config }) {
  const api = connect(config)
  let team
  try {
    team = await api.one("GET", "/team")
  } catch (error) {
    if (error.tag !== "latitude.Unauthorized" && error.tag !== "latitude.Forbidden") throw error
    throw coded(
      "E_CREDENTIALS_REJECTED",
      "Latitude.sh refused the API key from " + api.via + ": " + error.message,
      "make an API key in the dashboard, under Settings & Billing, API Keys, and put it where " + api.via + " takes it from",
    )
  }
  if (team === null || typeof team.slug !== "string") {
    throw coded("E_CREDENTIALS_REJECTED", "the API key from " + api.via + " belongs to no team", "use an API key of the team this stack deploys to")
  }
  // Who the key is: its user's email when it may read that, else only that it is a key.
  let principal = "an API key"
  try {
    const user = await api.one("GET", "/user/profile")
    if (user !== null && typeof user.email === "string") principal = user.email
  } catch (error) {
    // A key that can't read its user is still a key of the team.
  }
  const reaches = config.team === undefined || config.team === team.slug
  const tried = [{ step: api.via, outcome: reaches ? "reaches" : "elsewhere", detail: "team " + (team.name ?? team.slug) + " (" + team.slug + ")" }]
  return { team: team.slug, principal, via: api.via, tried }
}
