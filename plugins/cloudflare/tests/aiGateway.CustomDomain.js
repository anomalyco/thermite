// A case of "thermite plugin test" for cloudflare.aiGateway.CustomDomain.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const gateway = cloudflare.aiGateway.Gateway("gateway", {
  cacheInvalidateOnUpdate: false,
  cacheTtl: 0,
  collectLogs: false,
  rateLimitingInterval: 0,
  rateLimitingLimit: 0,
})

const made = cloudflare.aiGateway.CustomDomain("case", {
  gatewayId: gateway.id,
  domain: "thermite-test-aig.dev.example.org",
  zoneId: zone.id,
})

return { id: made.id }
