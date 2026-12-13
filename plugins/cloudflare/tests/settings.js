// A case of "thermite plugin test": settings of a zone. A setting is always there, so making one is taking it
// over, and deleting one puts back what it was. Against Cloudflare itself these are settings whose change nothing
// in dev.example.org notices.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const zoneId = zone.id

// The oldest TLS the zone takes: what each setting takes is in its schema, by the setting's name.
const tls = cloudflare.zones.Setting("tls", { zoneId, setting: "min_tls_version", value: "1.2" })
cloudflare.zones.Setting("rtt", { zoneId, setting: "0rtt", value: "on" })
// A setting that is a structure is managed in the fields the program names. This one stays off.
cloudflare.zones.Setting("hsts", { zoneId, setting: "security_header", value: { strictTransportSecurity: { enabled: false, maxAge: 3600 } } })

return { was: tls.initialValue, https: cloudflare.zones.getSetting({ zoneId, setting: "always_use_https" }).value }