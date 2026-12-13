const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const gateway = cloudflare.aiGateway.Gateway("gateway", {
  cacheInvalidateOnUpdate: false,
  cacheTtl: 0,
  collectLogs: false,
  rateLimitingInterval: 0,
  rateLimitingLimit: 0,
})

const made = cloudflare.aiGateway.GatewayDynamicRouting("case", {
  gatewayId: gateway.id,
  name: "thermite-test-route-renamed",
  elements: [
    { id: "start", type: "start", outputs: { next: { elementId: "end" } } },
    { id: "end", type: "end", outputs: {} },
  ],
})

return { id: made.id }
