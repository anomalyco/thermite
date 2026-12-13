// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.aiSearch.Token, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const cfApiKeySecret = random.Password("cfapikey", { length: 32 }).result

const made = cloudflare.aiSearch.Token("case", {
  "cfApiId": "a1b2c3d4e5f6-updated",
  "cfApiKey": cfApiKeySecret
})

return { id: made.id }
