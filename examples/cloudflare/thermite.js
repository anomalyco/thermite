// A small real app on Cloudflare: a Worker that keeps notes in an R2 bucket and counts its visits in a KV namespace,
// on its workers.dev address and on a hostname of a zone.
//
//   export CLOUDFLARE_API_TOKEN=...     a token that may edit Workers, KV, R2 and the zone's DNS
//   thermite lock                       pins ../../plugins/cloudflare by the hash of its files
//   thermite plan --stage dev
//   thermite apply --stage dev
//   thermite status --stage dev         the app's two addresses are among the outputs
//   thermite refresh --stage dev        what somebody changed in the dashboard since
//   thermite destroy --stage dev
//
// The two constants are the example account and a zone of it. Change them to deploy anywhere else.

const account = "00000000000000000000000000000001"
const domain = "dev.example.org"

// The plugin is a folder of this repository, named by its path from the project. The token is not in the program:
// the plugin takes it from CLOUDFLARE_API_TOKEN. The account is, and the token has to land there: one that
// reaches several accounts can't put this stack into another.
const cloudflare = thermite.plugin("../../plugins/cloudflare", { accountId: account })

// A read. It runs at plan, so the zone's ID is plain data.
const zone = cloudflare.zones.getZone({ name: domain })
const host = `thermite-test-${thermite.stage}.${domain}`

// Neither has a name here: thermite names them after the project, the stage and their ID.
const notes = cloudflare.r2.Bucket("notes", {})
const visits = cloudflare.kv.Namespace("visits", {})

const app = cloudflare.workers.Script("app", {
  code: thermite.asset("./worker"),
  compatibilityDate: "2026-11-01",
  bindings: {
    NOTES: { type: "r2_bucket", bucketName: notes.name },         // known after apply: it flows, and orders the two
    VISITS: { type: "kv_namespace", namespaceId: visits.id },
    GREETING: { type: "plain_text", text: `hello from ${thermite.stage}` },
  },
})

// The Worker's address on the account's workers.dev subdomain.
const address = cloudflare.workers.Subdomain("app", { script: app.name })

// The hostname: a proxied record that points nowhere, and a route that hands what arrives there to the Worker.
cloudflare.dns.Record("app", {
  zoneId: zone.id,
  type: "AAAA",
  name: host,
  content: "100::",
  proxied: true,
  comment: "thermite example: the notes app",
})
cloudflare.workers.Route("app", { zoneId: zone.id, pattern: `${host}/*`, script: app.name })

return { url: `https://${host}`, workersDev: address.url, bucket: notes.name, namespace: visits.id }
