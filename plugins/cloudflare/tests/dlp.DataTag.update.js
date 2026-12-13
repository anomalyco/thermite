// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dlp.DataTag, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentDataTagCategory = cloudflare.dlp.DataTagCategory("parentdatatagcategory", {})

const made = cloudflare.dlp.DataTag("case", {
  "categoryId": parentDataTagCategory.id,
  "description": "thermite-test-description-updated"
})

return { id: made.id }
