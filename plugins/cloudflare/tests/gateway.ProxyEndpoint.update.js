// A case of "thermite plugin test" for cloudflare.gateway.ProxyEndpoint.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.gateway.ProxyEndpoint("case", {
  "name": "thermite-test-proxy-endpoint-2",
  "kind": "ip"
})

return { id: made.id }
