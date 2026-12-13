// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.customPages.Asset, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.customPages.Asset("case", {
  "description": "thermite-test-description-updated",
  "url": "https://example.com"
})

return { id: made.id }
