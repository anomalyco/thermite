const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const provider = cloudflare.aiGateway.CustomProvider("provider", {
  name: "thermite-test-cost-provider",
  slug: "thermite-test-cost-provider",
  baseUrl: "https://example.com"
})

const made = cloudflare.aiGateway.CustomProviderCost("case", {
  accountProviderId: provider.id,
  model: "thermite-test-model",
  modelRule: "equals",
  costIn: 1,
  costOut: 2,
  tokenPricing: { inputTokens: 1, outputTokens: 2 }
})

return { id: made.id }
