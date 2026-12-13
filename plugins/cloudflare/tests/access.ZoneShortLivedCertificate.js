// A case of "thermite plugin test" for cloudflare.access.ZoneShortLivedCertificate: the short-lived certificate CA of a self-hosted application under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const parentZoneApplication = cloudflare.access.ZoneApplication("parentzoneapplication", {
  zoneId: zone.id,
  name: "thermite-test-access-apps-ca",
  type: "self_hosted",
  domain: "thermite-test-access-apps-ca.dev.example.org",
  sessionDuration: "24h"
})

const made = cloudflare.access.ZoneShortLivedCertificate("case", {
  zoneId: zone.id,
  appId: parentZoneApplication.id
})

return { id: made.id }
