// A case of "thermite plugin test" for cloudflare.aiGateway.ModelAlias.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const gateway = cloudflare.aiGateway.Gateway("gateway", {
  cacheInvalidateOnUpdate: false,
  cacheTtl: 0,
  collectLogs: false,
  rateLimitingInterval: 0,
  rateLimitingLimit: 0,
})

const made = cloudflare.aiGateway.ModelAlias("case", {
  gatewayId: gateway.id,
  name: "thermite-test-alias",
  models: [{ model: "thermite-test-model-updated" }],
})

return { id: made.id }
