// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.zones.TracingRules, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.zones.TracingRules("case", {
  "zoneId": zone.id,
  "rules": [
    {
      "action": "set_trace_settings",
      "actionParameters": {
        "samplingRatio": 1
      },
      "description": "thermite-test-description-updated",
      "enabled": true,
      "expression": "(http.host eq \"thermite-test.dev.example.org\")"
    }
  ]
})

return {}
