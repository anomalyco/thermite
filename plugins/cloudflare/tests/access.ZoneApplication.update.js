// A case of "thermite plugin test" for cloudflare.access.ZoneApplication: the same application with its session duration changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.access.ZoneApplication("case", {
  zoneId: zone.id,
  name: "thermite-test-zone-access-app",
  type: "self_hosted",
  domain: "thermite-test-zone-access-app.dev.example.org",
  sessionDuration: "12h"
})

return { id: made.id }
