// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dns.Firewall, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.dns.Firewall("case", {
  "upstreamIps": [
    "192.0.2.1"
  ],
  "deprecateAnyRequests": false
})

return { id: made.id }
