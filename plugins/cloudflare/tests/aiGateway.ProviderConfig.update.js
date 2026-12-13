// A case of "thermite plugin test" for cloudflare.aiGateway.ProviderConfig: a provider key stored in the Secrets Store of a gateway. The same program with the key changed in place.
// Cloudflare reads the key from a secret of the store named <gateway>_<provider>_<alias>, which carries the ai_gateway scope
// and must hold the value the config sends, so the case makes the store, the secret and the gateway as well.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const value = random.Password("value", { length: 33, special: false }).result

const store = cloudflare.secretsStore.Store("store", { name: "thermite-test-providers-store" })

const gateway = cloudflare.aiGateway.Gateway("gateway", {
  cacheInvalidateOnUpdate: false,
  cacheTtl: 0,
  collectLogs: false,
  rateLimitingInterval: 0,
  rateLimitingLimit: 0,
  storeId: store.id,
})

const keySecret = cloudflare.secretsStore.Secret("key", {
  storeId: store.id,
  name: gateway.id + "_openai_thermite-test-key",
  value,
  scopes: ["ai_gateway"],
})

const made = cloudflare.aiGateway.ProviderConfig("case", {
  gatewayId: gateway.id,
  alias: "thermite-test-key",
  defaultConfig: false,
  providerSlug: "openai",
  secretId: keySecret.id,
  secret: value,
})

return { id: made.id }
