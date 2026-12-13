// The program of leakedCredentials.Check.js after an edit: the checks are switched off.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.leakedCredentials.Check("case", {
  zoneId: zone.id,
  enabled: false
})

return { was: made.initialValue }
