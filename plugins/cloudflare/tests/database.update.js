// The update of the case database: read replication on, in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const database = cloudflare.d1.Database("database", { readReplication: { mode: "auto" } })

return { id: database.id, name: database.name }
