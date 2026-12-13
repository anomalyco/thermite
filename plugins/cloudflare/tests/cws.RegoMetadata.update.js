// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.cws.RegoMetadata, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.cws.RegoMetadata("case", {
  "data": "thermite-test",
  "importPath": "thermite-test-updated"
})

return { id: made.id }
