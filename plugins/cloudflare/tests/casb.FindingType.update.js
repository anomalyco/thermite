// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.casb.FindingType, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.casb.FindingType("case", {
  "appliesToAllIntegrations": false,
  "assetClass": "GoogleWorkspaceFile",
  "assetVendor": "thermite-test",
  "description": "thermite-test-description",
  "expression": "(http.host eq \"thermite-test.dev.example.org\")",
  "severity": "thermite-test"
})

return { id: made.id }
