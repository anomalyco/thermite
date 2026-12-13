// A case of "thermite plugin test" for cloudflare.workersForPlatforms.DispatchNamespace.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.workersForPlatforms.DispatchNamespace("case", { name: "thermite-test-dispatch-ns", trustedWorkers: false })

return { id: made.id }
