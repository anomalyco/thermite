// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.loadBalancers.AccountLoadBalancer, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.loadBalancers.AccountLoadBalancer("case", {
  "defaultPools": [
    "238797c8c41adaf562c22d29a75000ad"
  ],
  "fallbackPool": "thermite-test",
  "description": "thermite-test-description-updated"
})

return { id: made.id }
