// The program of settings.js after an edit: each setting gets another value.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const zoneId = zone.id

const tls = cloudflare.zones.Setting("tls", { zoneId, setting: "min_tls_version", value: "1.1" })
cloudflare.zones.Setting("rtt", { zoneId, setting: "0rtt", value: "off" })
cloudflare.zones.Setting("hsts", { zoneId, setting: "security_header", value: { strictTransportSecurity: { enabled: false, maxAge: 7200, includeSubdomains: false } } })

return { was: tls.initialValue, https: cloudflare.zones.getSetting({ zoneId, setting: "always_use_https" }).value }