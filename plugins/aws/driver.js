// The aws plugin's driver: asynchronous JavaScript over the standard library, and all the plugin knows about AWS.
// The engine calls apply to create or update a resource, read for refresh and adopt, destroy to delete one, query
// for a read of the program's, and callerIdentity to learn where a credential lands.
//
// Every resource is driven through its own service's API: a type the factory generated (scripts/factory) runs on
// lib/generic.js, from the operations of the service's Smithy model its data names. Cloud Control API is excluded by
// policy, for its latency (README.md).
//
// Every change observes what is live and then ensures it (D23): a create that already happened is found and not
// repeated, something that exists and isn't this stack's is left alone (E_OWNED), and an update whose resource is
// gone says so (E_RESOURCE_GONE).

import { connect, callerIdentity as whoami } from "./lib/client.js"
import { generic } from "./lib/generic.js"
import { readOf } from "./lib/reads.js"

// The types written by hand: what no operation of a model says alone.
const OWN = {}

function typeOf(input) {
  const own = OWN[input.type]
  if (own !== undefined) return own
  if (input.def?.driver?.generic === true) return generic
  throw new Error("the aws plugin's driver has no type " + input.type)
}

export async function apply(input) {
  return typeOf(input).apply(await connect(input.config), input)
}

export async function read(input) {
  return typeOf(input).read(await connect(input.config), input)
}

export async function destroy(input) {
  return typeOf(input).destroy(await connect(input.config), input)
}

// Every read of the plugin. A read that finds nothing resolves with null: the engine makes that an error for a
// get* and the answer for a find*.
export async function query(input) {
  const read = readOf(input)
  if (read === undefined) throw new Error("the aws plugin's driver has no read " + input.read)
  return read(await connect(input.config), input.args ?? {}, input)
}

// Who the credentials in use are, and which account they land in (lib/identity.js).
export async function callerIdentity(input) {
  return whoami(input)
}
