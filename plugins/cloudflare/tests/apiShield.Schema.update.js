// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.apiShield.Schema, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.apiShield.Schema("case", {
  "zoneId": zone.id,
  "file": "thermite-test",
  "kind": "openapi_v3",
  "validationEnabled": false
})

return { id: made.id }
