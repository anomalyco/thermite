// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.magicWan.GreTunnel, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.magicWan.GreTunnel("case", {
  "cloudflareGreEndpoint": "203.0.113.1",
  "customerGreEndpoint": "203.0.113.1",
  "interfaceAddress": "192.0.2.1",
  "automaticReturnRouting": false
})

return { id: made.id }
