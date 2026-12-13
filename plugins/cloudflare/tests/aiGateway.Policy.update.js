// A case of "thermite plugin test" for cloudflare.aiGateway.Policy.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const gateway = cloudflare.aiGateway.Gateway("gateway", {
  "authentication": true,
  "cacheInvalidateOnUpdate": false,
  "cacheTtl": 0,
  "collectLogs": false,
  "rateLimitingInterval": 0,
  "rateLimitingLimit": 0
})

const made = cloudflare.aiGateway.Policy("case", {
  "gatewayId": gateway.id,
  "name": "thermite-test-policy",
  "action": {
    "type": "block"
  },
  "actor": "{cf.user.email}-updated",
  "condition": "true",
  "enabled": true,
  "resource": {
    "providers": ["openai"]
  }
})

return { id: made.id }
