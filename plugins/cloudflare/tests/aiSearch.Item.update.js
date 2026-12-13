// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.aiSearch.Item, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentNamespaceInstance = cloudflare.aiSearch.NamespaceInstance("parentnamespaceinstance", {
  "namespace": "thermite-test-namespace",
  "aiGatewayId": "thermite-test"
})

const made = cloudflare.aiSearch.Item("case", {
  "namespace": "thermite-test-namespace",
  "id": parentNamespaceInstance.id,
  "file": "thermite-test",
  "metadata": "thermite-test",
  "waitForCompletion": false
})

return { id: made.id }
