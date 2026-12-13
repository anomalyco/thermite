// The update of the case kv.Value: another value under the same key.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const namespace = cloudflare.kv.Namespace("namespace", {})

cloudflare.kv.Value("case", { namespaceId: namespace.id, keyName: "thermite-test-key", value: "the second value" })
