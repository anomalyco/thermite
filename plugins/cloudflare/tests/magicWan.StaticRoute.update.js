// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.magicWan.StaticRoute, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.magicWan.StaticRoute("case", {
  "nexthop": "203.0.113.1",
  "prefix": "192.0.2.0/24",
  "priority": 1,
  "description": "thermite-test-description-updated"
})

return { id: made.id }
