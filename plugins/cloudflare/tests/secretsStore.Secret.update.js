// A case of "thermite plugin test" for cloudflare.secretsStore.Secret: a secret of a store thermite makes, whose value
// is a random password. Its update changes the comment in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const value = random.Password("value", { length: 32 }).result

const store = cloudflare.secretsStore.Store("store", { name: "thermite-test-secrets-store" })

const made = cloudflare.secretsStore.Secret("case", {
  storeId: store.id,
  name: "THERMITE_TEST_SECRET",
  value,
  scopes: ["workers"],
  comment: "changed by thermite's tests",
})

return { id: made.id }
