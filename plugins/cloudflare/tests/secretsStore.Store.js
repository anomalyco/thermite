// A case of "thermite plugin test" for cloudflare.secretsStore.Store.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.secretsStore.Store("case", { name: "thermite-test-store" })

return { id: made.id }
