// The program of records.js after an edit: every record changes in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const zoneId = zone.id

cloudflare.dns.Record("a", { zoneId, name: "thermite-test-a", type: "A", content: "192.0.2.20", ttl: 600, comment: "made by thermite's tests, and changed" })
// The comment is no longer declared: it goes.
cloudflare.dns.Record("a-second", { zoneId, name: "thermite-test-a", type: "A", content: "192.0.2.21", ttl: 300 })
// No longer proxied, and with a TTL of its own.
cloudflare.dns.Record("aaaa", { zoneId, name: "thermite-test-v6", type: "AAAA", content: "2001:db8::10", ttl: 600 })
// Proxied now.
cloudflare.dns.Record("cname", { zoneId, name: "thermite-test-www.dev.example.org", type: "CNAME", content: "thermite-test-a.dev.example.org", proxied: true })
cloudflare.dns.Record("mx", { zoneId, name: "thermite-test-mail", type: "MX", content: "mx2.example.com", priority: 20, ttl: 3600 })
cloudflare.dns.Record("txt", { zoneId, name: "thermite-test-txt", type: "TXT", content: "v=spf1 -all", comment: "nothing sends mail" })
cloudflare.dns.Record("srv", { zoneId, name: "_sip._tcp.thermite-test-srv", type: "SRV", data: { priority: 20, weight: 5, port: 5061, target: "sip2.example.com" } })
cloudflare.dns.Record("caa", { zoneId, name: "thermite-test-caa", type: "CAA", data: { flags: 0, tag: "issuewild", value: "letsencrypt.org" } })
cloudflare.dns.Record("ns", { zoneId, name: "thermite-test-sub", type: "NS", content: "ns2.example.com", ttl: 3600 })

return { zone: zone.name, nowhere: cloudflare.dns.findRecords({ zoneId, name: "thermite-test-nowhere" }).length }