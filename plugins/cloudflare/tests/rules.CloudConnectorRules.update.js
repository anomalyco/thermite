// A case of "thermite plugin test" for cloudflare.rules.CloudConnectorRules.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.rules.CloudConnectorRules("case", {
  "zoneId": zone.id,
  "rules": [
    {
      "description": "thermite-test-rule-updated",
      "enabled": false,
      "expression": "(http.host eq \"thermite-test.dev.example.org\")",
      "parameters": {
        "host": "thermite-test.s3.eu-north-1.amazonaws.com"
      },
      "provider": "aws_s3"
    }
  ]
})

return {}
