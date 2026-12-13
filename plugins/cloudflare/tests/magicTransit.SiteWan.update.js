// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.magicTransit.SiteWan, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentSite = cloudflare.magicTransit.Site("parentsite", {})

const made = cloudflare.magicTransit.SiteWan("case", {
  "siteId": parentSite.id,
  "physport": 1,
  "healthCheckRate": "low"
})

return { id: made.id }
