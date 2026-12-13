// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.customPages.ZoneAsset, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.customPages.ZoneAsset("case", {
  "zoneId": zone.id,
  "description": "thermite-test-description-updated",
  "url": "https://example.com"
})

return { id: made.id }
