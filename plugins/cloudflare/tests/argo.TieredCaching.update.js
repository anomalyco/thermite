// A case of "thermite plugin test" for cloudflare.argo.TieredCaching, about the zone's Tiered Cache setting (value on, then off in place).

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.argo.TieredCaching("case", {
  "zoneId": zone.id,
  "value": "off"
})

return { id: made.id }
