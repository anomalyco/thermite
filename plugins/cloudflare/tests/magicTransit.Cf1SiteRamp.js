// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.magicTransit.Cf1SiteRamp, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentCf1Site = cloudflare.magicTransit.Cf1Site("parentcf1site", {})

const made = cloudflare.magicTransit.Cf1SiteRamp("case", {
  "cf1SiteId": parentCf1Site.id
})

return { id: made.id }
