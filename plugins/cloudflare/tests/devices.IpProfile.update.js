// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.devices.IpProfile, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.devices.IpProfile("case", {
  "match": "identity.email == \"test@cloudflare.com\"",
  "precedence": 100,
  "subnetId": "b70ff985-a4ef-4643-bbbc-4a0ed4fc8415",
  "description": "thermite-test-description-updated"
})

return { id: made.id }
