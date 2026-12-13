// A case of "thermite plugin test": leaked credential checks of a zone. They are always there, so making one is taking it over, and deleting it puts back what it was.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.leakedCredentials.Check("case", {
  zoneId: zone.id,
  enabled: true
})

return { was: made.initialValue }
