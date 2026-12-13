// A case of "thermite plugin test" for cloudflare.agents.MemoryNamespace.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.agents.MemoryNamespace("case", { name: "thermite-test-memory-namespace" })

return { id: made.id, name: made.name }
