// cloudflare.r2.Bucket: an R2 bucket.

import { coded, typed } from "./api.js"

// A bucket that still holds objects can't be deleted.
const CODES = { 10008: "cloudflare.r2.BucketNotEmpty" }

const DEFAULT = "default"

// A bucket's physical ID is its name. A bucket of a jurisdiction is another bucket than one of the same name
// outside it, so there the jurisdiction comes first: "eu/assets".
const physicalOf = (jurisdiction, name) => (jurisdiction === DEFAULT ? name : jurisdiction + "/" + name)

function parts(physical) {
  const at = physical.indexOf("/")
  return at < 0 ? [DEFAULT, physical] : [physical.slice(0, at), physical.slice(at + 1)]
}

// A bucket of a jurisdiction is reached with a header that names it.
const scope = (jurisdiction) => (jurisdiction === DEFAULT ? {} : { "cf-r2-jurisdiction": jurisdiction })

const pathOf = (api, name) => api.inAccount("/r2/buckets/" + encodeURIComponent(name))

const outputs = (bucket) => ({
  name: bucket.name,
  location: bucket.location ?? null,
  jurisdiction: bucket.jurisdiction ?? DEFAULT,
  creationDate: bucket.creation_date ?? null,
})

// A bucket's storage class is the one thing of it that changes in place.
async function ensureClass(api, jurisdiction, bucket, wanted) {
  if (wanted === undefined || bucket.storage_class === wanted) return bucket
  return api.request("PATCH", pathOf(api, bucket.name), { headers: { ...scope(jurisdiction), "cf-r2-storage-class": wanted } })
}

// R2 keeps the name of a bucket that was just deleted for a minute: a bucket made under it before then is refused
// with 10073, which says until when. A replace that keeps the name deletes the old bucket first, so the create waits
// that out once.
const RECREATION_BLOCKED = 10073

async function makeBucket(api, jurisdiction, name, props) {
  const make = () =>
    api.request("POST", api.inAccount("/r2/buckets"), {
      headers: scope(jurisdiction),
      json: { name, locationHint: props.location, storageClass: props.storageClass },
      codes: { [RECREATION_BLOCKED]: "cloudflare.Conflict" },
    })
  try {
    return await make()
  } catch (error) {
    const until = /blocked until (\S+?)\.?$/.exec(error.message ?? "")
    if (error.tag !== "cloudflare.Conflict" || !String(error.message).includes(String(RECREATION_BLOCKED)) || until === null) throw error
    const wait = Math.min(70_000, Math.max(0, Date.parse(until[1]) - Date.now()) + 1_000)
    await time.sleep(wait)
    return make()
  }
}

// Observe, then ensure (D23).
async function apply(api, { op, props, prior, physical, recovering }) {
  if (op === "update") {
    const [jurisdiction, name] = parts(physical)
    const live = await api.request("GET", pathOf(api, name), { headers: scope(jurisdiction), missing: true })
    if (live === null) throw coded("E_RESOURCE_GONE", "the bucket " + name + " that this update expects no longer exists")
    // A class the program stopped declaring goes back to the default.
    const wanted = props.storageClass ?? (prior !== null && prior.inputs.storageClass !== undefined ? "Standard" : undefined)
    return { physical, outputs: outputs(await ensureClass(api, jurisdiction, live, wanted)) }
  }
  const name = props.name ?? physical
  const jurisdiction = props.jurisdiction ?? DEFAULT
  const live = await api.request("GET", pathOf(api, name), { headers: scope(jurisdiction), missing: true })
  if (live !== null && !recovering) {
    throw coded(
      "E_OWNED",
      "the account already has a bucket named " + name + ", and this stack didn't make it",
      "adopt it with the option adopt: \"" + physicalOf(jurisdiction, name) + "\", or give this bucket another name",
    )
  }
  const bucket = live === null ? await makeBucket(api, jurisdiction, name, props) : await ensureClass(api, jurisdiction, live, props.storageClass)
  return { physical: physicalOf(jurisdiction, name), outputs: outputs(bucket) }
}

async function read(api, { physical, row }) {
  const [jurisdiction, name] = parts(physical)
  const bucket = await api.request("GET", pathOf(api, name), { headers: scope(jurisdiction), missing: true })
  if (bucket === null) return null
  const declared = row === undefined ? {} : row.inputs
  const props = {
    name: bucket.name,
    jurisdiction: bucket.jurisdiction ?? DEFAULT,
    storageClass: bucket.storage_class ?? null,
    // The location a program gives is a hint for where a new bucket goes. Where a bucket is never changes, so
    // the hint is what it was; a bucket that is adopted has the location it is in.
    location: declared.location ?? (bucket.location === undefined ? null : String(bucket.location).toLowerCase()),
  }
  return { physical, props, outputs: outputs(bucket) }
}

// A bucket is deleted empty. One that still holds objects stays, and so does every object in it.
async function destroy(api, { physical }) {
  const [jurisdiction, name] = parts(physical)
  try {
    await api.request("DELETE", pathOf(api, name), { headers: scope(jurisdiction), missing: true, codes: CODES })
  } catch (error) {
    if (error.tag !== "cloudflare.r2.BucketNotEmpty") throw error
    throw typed(
      error.tag,
      "the bucket " + name + " still holds objects, and Cloudflare deletes a bucket only when it is empty. Delete its objects and run the command again, or keep the bucket with the option retain: true",
    )
  }
}

export const bucket = { apply, read, destroy }
