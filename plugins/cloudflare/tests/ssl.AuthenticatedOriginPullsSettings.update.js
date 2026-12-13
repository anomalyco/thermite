// A case of "thermite plugin test": zone-level authenticated origin pulls of dev.example.org. A setting is always there, so making one takes it over and deleting one puts back what it was.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.ssl.AuthenticatedOriginPullsSettings("case", {
  "zoneId": zone.id,
  "enabled": false
})

return {}
