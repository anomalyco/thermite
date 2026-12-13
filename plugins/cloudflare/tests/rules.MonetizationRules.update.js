// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.rules.MonetizationRules, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.rules.MonetizationRules("case", {
  "zoneId": zone.id,
  "rules": [
    {
      "address": "192.0.2.1",
      "expression": "(http.host eq \"thermite-test.dev.example.org\")",
      "scheme": "exact",
      "description": "thermite-test-description-updated"
    }
  ]
})

return {}
