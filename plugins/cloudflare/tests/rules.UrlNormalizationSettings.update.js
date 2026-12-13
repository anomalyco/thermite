// A case of "thermite plugin test" for cloudflare.rules.UrlNormalizationSettings, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.rules.UrlNormalizationSettings("case", {
  "zoneId": zone.id,
  "scope": "incoming",
  "type": "rfc3986"
})

return {}
