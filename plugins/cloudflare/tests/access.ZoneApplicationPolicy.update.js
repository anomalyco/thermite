// A case of "thermite plugin test" for cloudflare.access.ZoneApplicationPolicy: an allow policy for one email address on a zone-level application.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const app = cloudflare.access.ZoneApplication("app", {
  zoneId: zone.id,
  name: "thermite-test-zone-access-policy-app",
  type: "self_hosted",
  domain: "thermite-test-zone-access-policy-app.dev.example.org",
  sessionDuration: "24h"
})

const made = cloudflare.access.ZoneApplicationPolicy("case", {
  zoneId: zone.id,
  appId: app.id,
  name: "thermite-test-zone-access-policy",
  decision: "allow",
  include: [{ email: { email: "thermite-test@dev.example.org" } }],
  purposeJustificationRequired: true,
  purposeJustificationPrompt: "thermite-test"
})

return { id: made.id }
