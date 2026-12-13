// A case of "thermite plugin test" for cloudflare.artifacts.Namespace.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.artifacts.Namespace("case", { jurisdiction: "unrestricted" })

return { id: made.id, namespace: made.namespace }
