// A case of "thermite plugin test": a D1 database thermite names. Its update turns its read replication on.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const database = cloudflare.d1.Database("database", { readReplication: { mode: "disabled" } })

return { id: database.id, name: database.name }
