// A case of "thermite plugin test" for cloudflare.aiGateway.CustomProvider.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.aiGateway.CustomProvider("case", {
  "name": "thermite-test-provider",
  "slug": "thermite-test-provider",
  "baseUrl": "https://example.com/v1",
  "description": "thermite test updated"
})

return { id: made.id }
