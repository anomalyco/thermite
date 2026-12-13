// The update of the case route: the route sends its requests to another Worker, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const first = cloudflare.workers.Script("first", { content: "export default { fetch() { return new Response(\"first\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const second = cloudflare.workers.Script("second", { content: "export default { fetch() { return new Response(\"second\") } }", main: "index.js", compatibilityDate: "2026-11-01" })

const route = cloudflare.workers.Route("route", { zoneId: zone.id, pattern: "thermite-test-route.dev.example.org/*", script: second.name })

return { route: route.id }
