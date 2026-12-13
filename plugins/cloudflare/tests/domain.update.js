// The update of the case domain: the hostname moves to another Worker, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const first = cloudflare.workers.Script("first", { content: "export default { fetch() { return new Response(\"first\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const second = cloudflare.workers.Script("second", { content: "export default { fetch() { return new Response(\"second\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const domain = cloudflare.workers.Domain("domain", { zoneId: zone.id, hostname: "thermite-test-domain.dev.example.org", script: second.name })

return { domain: domain.id, zone: domain.zoneName }
