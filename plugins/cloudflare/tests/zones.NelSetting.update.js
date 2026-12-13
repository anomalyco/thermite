// A case of "thermite plugin test" for cloudflare.zones.NelSetting, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.zones.NelSetting("case", {
  "zoneId": zone.id,
  "value": {
    "enabled": false
  }
})

return { id: made.id }
