// A case of "thermite plugin test" for cloudflare.kv.Value: a key of a namespace thermite names, and its value. Its
// update changes the value in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const namespace = cloudflare.kv.Namespace("namespace", {})

cloudflare.kv.Value("case", { namespaceId: namespace.id, keyName: "thermite-test-key", value: "the first value" })
