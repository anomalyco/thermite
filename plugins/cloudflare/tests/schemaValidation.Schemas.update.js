// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.schemaValidation.Schemas, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.schemaValidation.Schemas("case", {
  "zoneId": zone.id,
  "kind": "openapi_v3",
  "source": "<schema file contents>",
  "validationEnabled": false
})

return { id: made.id }
