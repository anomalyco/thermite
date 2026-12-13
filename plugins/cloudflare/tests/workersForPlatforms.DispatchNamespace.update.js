// The same program as workersForPlatforms.DispatchNamespace.js with one prop changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workersForPlatforms.DispatchNamespace("case", { name: "thermite-test-dispatch-ns", trustedWorkers: true })

return { id: made.id }
