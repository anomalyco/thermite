// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.cloudforceOne.StructuredRule, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.cloudforceOne.StructuredRule("case", {
  "condition": {
    "conditions": [
      {
        "type": "scalar"
      }
    ],
    "operator": "and",
    "type": "group"
  },
  "description": "thermite-test-description-updated"
})

return { id: made.id }
