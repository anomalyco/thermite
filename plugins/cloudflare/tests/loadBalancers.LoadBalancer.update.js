// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.loadBalancers.LoadBalancer, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.loadBalancers.LoadBalancer("case", {
  "zoneId": zone.id,
  "defaultPools": [
    "238797c8c41adaf562c22d29a75000ad"
  ],
  "fallbackPool": "thermite-test",
  "description": "thermite-test-description-updated"
})

return { id: made.id }
