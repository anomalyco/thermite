// The cloudflare plugin's driver: asynchronous JavaScript over the standard library, and all the plugin knows about
// Cloudflare's API. The engine calls apply to create or update a resource, read for refresh and adopt, destroy to
// delete one, query for a read of the program's, and callerIdentity to learn where a credential lands.
//
// Every change observes what is live and then ensures it (D23): a create that already happened is found and not
// repeated, something that exists and isn't this stack's is left alone (E_OWNED), and an update whose resource is
// gone says so (E_RESOURCE_GONE).

import { coded, connect } from "./lib/api.js"
import { database } from "./lib/d1.js"
import { findRecords, record } from "./lib/dns.js"
import { generic } from "./lib/generic.js"
import { namespace } from "./lib/kv.js"
import { query as generatedRead } from "./lib/reads.js"
import { bucket } from "./lib/r2.js"
import { ruleset } from "./lib/rulesets.js"
import { config, tunnel, tunnelByName } from "./lib/tunnels.js"
import { accountSubdomain, domain, route, script, subdomain } from "./lib/workers.js"
import { setting, settingOf, zone, zoneByName } from "./lib/zones.js"

const TYPES = {
  "cloudflare.zones.Zone": zone,
  "cloudflare.zones.Setting": setting,
  "cloudflare.dns.Record": record,
  "cloudflare.rulesets.Ruleset": ruleset,
  "cloudflare.tunnels.Tunnel": tunnel,
  "cloudflare.tunnels.Config": config,
  "cloudflare.r2.Bucket": bucket,
  "cloudflare.kv.Namespace": namespace,
  "cloudflare.d1.Database": database,
  "cloudflare.workers.Script": script,
  "cloudflare.workers.Subdomain": subdomain,
  "cloudflare.workers.Route": route,
  "cloudflare.workers.Domain": domain,
}

const READS = {
  "cloudflare.zones.getZone": zoneByName,
  "cloudflare.zones.findZone": zoneByName,
  "cloudflare.zones.getSetting": settingOf,
  "cloudflare.tunnels.getTunnel": tunnelByName,
  "cloudflare.tunnels.findTunnel": tunnelByName,
  "cloudflare.workers.getSubdomain": accountSubdomain,
  "cloudflare.dns.findRecords": findRecords,
}

// A type written by hand has its own file in lib/. A type the factory generated (scripts/factory) has its data in
// types.json, and lib/generic.js works from it.
function typeOf(input) {
  const type = TYPES[input.type] ?? (input.def?.driver?.generic === true ? generic : undefined)
  if (type === undefined) throw new Error("the cloudflare plugin's driver has no type " + input.type)
  return type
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

// Every read of the plugin. A read that finds nothing resolves with null: the engine makes that an error for a
// get* and the answer for a find*.
export async function query(input) {
  const read = READS[input.read]
  if (read !== undefined) return read(connect(input.config), input.args ?? {})
  // A read the factory generated (scripts/factory) has its data in types.json, and lib/reads.js works from it.
  if (input.def?.driver?.generic === true) return generatedRead(connect(input.config), input)
  throw new Error("the cloudflare plugin's driver has no read " + input.read)
}

// Who the credential in use is, and which account it lands in. A token can reach several accounts. The one the
// instance names is the one it lands in, when the token reaches it; an instance that names none gets the token's
// account only when the token has exactly one, because nothing else says which of them a stack belongs to.
export async function callerIdentity({ config }) {
  const api = connect(config)
  let accounts
  try {
    accounts = await api.list("/accounts")
  } catch (error) {
    if (error.tag !== "cloudflare.Unauthorized" && error.tag !== "cloudflare.InvalidRequest") throw error
    throw coded(
      "E_CREDENTIALS_REJECTED",
      "Cloudflare refused the API token from " + api.via + ": " + error.message,
      "make a token that is active and can read the account, and put it where " + api.via + " takes it from",
    )
  }
  const named = (account) => "account " + account.name + " (" + account.id + ")"
  const tried = accounts.map((account) => ({
    step: api.via,
    outcome: config.accountId === undefined || account.id === config.accountId ? "reaches" : "elsewhere",
    detail: named(account),
  }))
  let accountId
  if (config.accountId !== undefined) {
    // A token that doesn't reach the account lands elsewhere, and the engine says so (E_WRONG_ACCOUNT).
    const reached = accounts.find((account) => account.id === config.accountId) ?? accounts[0]
    accountId = reached === undefined ? null : reached.id
  } else if (accounts.length === 1) {
    accountId = accounts[0].id
  } else {
    throw coded(
      "E_CREDENTIALS_AMBIGUOUS",
      accounts.length === 0
        ? "the API token from " + api.via + " reaches no account"
        : "the API token from " + api.via + " reaches " + accounts.length + " accounts, and the plugin's config names none: " + accounts.map(named).join(", "),
      accounts.length === 0
        ? "use a token that has permissions in the account this stack deploys to"
        : "set accountId in the plugin's config to the account this stack deploys to",
    )
  }
  // Who the token is: its user's email when it may read that, else its own ID, else only that it is a token.
  let principal = "an API token"
  try {
    const user = await api.request("GET", "/user")
    if (typeof user.email === "string") principal = user.email
  } catch (error) {
    try {
      principal = "API token " + (await api.request("GET", "/user/tokens/verify")).id
    } catch (again) {
      // An account's own token is nobody's.
    }
  }
  return { accountId, principal, via: api.via, tried }
}
