// A case of "thermite plugin test" for cloudflare.aiGateway.Gateway. The same program with one prop changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.aiGateway.Gateway("case", {
  "authentication": true,
  "cacheInvalidateOnUpdate": true,
  "cacheTtl": 60,
  "collectLogs": true,
  "rateLimitingInterval": 1,
  "rateLimitingLimit": 1
})

return { id: made.id }
