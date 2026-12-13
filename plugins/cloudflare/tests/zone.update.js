// The program of zone.js after an edit: the zone is paused, which changes it where it is, and its SSL mode is
// another.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.Zone("zone", { name: "thermite-test-zone.example", type: "full", paused: true })

cloudflare.zones.Setting("ssl", { zoneId: zone.id, setting: "ssl", value: "full" })
cloudflare.zones.Setting("https", { zoneId: zone.id, setting: "always_use_https", value: "on" })
cloudflare.zones.Setting("tls", { zoneId: zone.id, setting: "min_tls_version", value: "1.2" })

cloudflare.dns.Record("apex", { zoneId: zone.id, name: "@", type: "A", content: "192.0.2.1", proxied: true })

return { id: zone.id, nameServers: zone.nameServers }