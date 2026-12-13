// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.magicTransit.SiteAcl, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentSite = cloudflare.magicTransit.Site("parentsite", {})

const made = cloudflare.magicTransit.SiteAcl("case", {
  "siteId": parentSite.id,
  "lan1": {
    "lanId": "thermite-test"
  },
  "lan2": {
    "lanId": "thermite-test"
  },
  "description": "thermite-test-description-updated"
})

return { id: made.id }
