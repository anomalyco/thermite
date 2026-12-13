// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.addressing.DlsPrefixBinding, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.addressing.DlsPrefixBinding("case", {
  "cidr": "10.0.1.0/24",
  "prefixId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "regionKey": "eu-updated"
})

return { id: made.id }
