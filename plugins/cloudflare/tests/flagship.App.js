// A case of "thermite plugin test" for cloudflare.flagship.App.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.flagship.App("case", { name: "thermite-test-flagship-app" })

return { id: made.id, name: made.name }
