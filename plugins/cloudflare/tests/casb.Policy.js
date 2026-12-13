// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.casb.Policy, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.casb.Policy("case", {
  "actions": {},
  "appliesToAllIntegrations": false,
  "displayName": "thermite-test-displayname",
  "enabled": true,
  "findingTypeId": "5a7d9e2f-1b3c-4d5e-8f6a-7b8c9d0e1f2a"
})

return { id: made.id }
