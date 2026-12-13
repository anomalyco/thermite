// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.intel.SinkholeIngress, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.intel.SinkholeIngress("case", {
  "zoneId": zone.id,
  "sinkholeId": "thermite-test-sinkhole-id",
  "cidr": "thermite-test-updated"
})

return { id: made.id }
