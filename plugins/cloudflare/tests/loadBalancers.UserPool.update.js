// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.loadBalancers.UserPool, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.loadBalancers.UserPool("case", {
  "origins": [
    {}
  ],
  "description": "thermite-test-description-updated"
})

return { id: made.id }
