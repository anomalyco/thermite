// A case of "thermite plugin test": a record of every common type in the zone the tests have, with what a record
// can say besides its value. Against Cloudflare itself, with --live, the records are made in dev.example.org of
// the example account under names that start with thermite-test-, and deleted again.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const zoneId = zone.id

// Two addresses under one name: a zone holds several records of a name and a type.
cloudflare.dns.Record("a", { zoneId, name: "thermite-test-a", type: "A", content: "192.0.2.10", ttl: 300, comment: "made by thermite's tests" })
cloudflare.dns.Record("a-second", { zoneId, name: "thermite-test-a", type: "A", content: "192.0.2.11", ttl: 300 })
// A proxied record has no TTL of its own.
cloudflare.dns.Record("aaaa", { zoneId, name: "thermite-test-v6", type: "AAAA", content: "100::", proxied: true })
// A full name, in capitals and with a dot at its end: the record is the same one.
cloudflare.dns.Record("cname", { zoneId, name: "thermite-test-www.dev.example.org", type: "CNAME", content: "Thermite-Test-A.dev.example.org.", ttl: 1 })
cloudflare.dns.Record("mx", { zoneId, name: "thermite-test-mail", type: "MX", content: "mx1.example.com", priority: 10, ttl: 3600 })
cloudflare.dns.Record("txt", { zoneId, name: "thermite-test-txt", type: "TXT", content: "v=spf1 include:_spf.example.com ~all" })
// The structured types take their value as data.
cloudflare.dns.Record("srv", { zoneId, name: "_sip._tcp.thermite-test-srv", type: "SRV", data: { priority: 10, weight: 5, port: 5060, target: "sip.example.com" } })
cloudflare.dns.Record("caa", { zoneId, name: "thermite-test-caa", type: "CAA", data: { flags: 0, tag: "issue", value: "letsencrypt.org" } })
cloudflare.dns.Record("ns", { zoneId, name: "thermite-test-sub", type: "NS", content: "ns1.example.com", ttl: 86400 })

return { zone: zone.name, nowhere: cloudflare.dns.findRecords({ zoneId, name: "thermite-test-nowhere" }).length }