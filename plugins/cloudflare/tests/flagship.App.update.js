// The same program with one prop changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.flagship.App("case", { name: "thermite-test-flagship-app-2" })

return { id: made.id, name: made.name }
