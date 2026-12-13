// A case of "thermite plugin test": a Worker with a hostname of its own under the zone. Cloudflare makes the
// hostname's record and its certificate, and takes both away when the hostname is detached.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const first = cloudflare.workers.Script("first", { content: "export default { fetch() { return new Response(\"first\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const domain = cloudflare.workers.Domain("domain", { zoneId: zone.id, hostname: "thermite-test-domain.dev.example.org", script: first.name })

return { domain: domain.id, zone: domain.zoneName }
