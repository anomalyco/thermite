// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.magicTransit.SiteLan, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentSite = cloudflare.magicTransit.Site("parentsite", {})

const made = cloudflare.magicTransit.SiteLan("case", {
  "siteId": parentSite.id,
  "bondId": 2
})

return { id: made.id }
