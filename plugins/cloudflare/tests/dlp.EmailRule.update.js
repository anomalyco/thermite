// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dlp.EmailRule, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.dlp.EmailRule("case", {
  "action": {
    "action": "Block"
  },
  "conditions": [
    {
      "operator": "InList",
      "selector": "Recipients",
      "value": "thermite-test"
    }
  ],
  "enabled": true,
  "description": "thermite-test-description-updated"
})

return { id: made.id }
