const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const gateway = cloudflare.aiGateway.Gateway("gateway", {
  cacheInvalidateOnUpdate: false,
  cacheTtl: 0,
  collectLogs: false,
  rateLimitingInterval: 0,
  rateLimitingLimit: 0,
})

const made = cloudflare.aiGateway.Dataset("case", {
  gatewayId: gateway.id,
  name: "thermite-test-dataset",
  enable: false,
  filters: [{ key: "provider", operator: "eq", value: ["openai"] }],
})

return { id: made.id }
