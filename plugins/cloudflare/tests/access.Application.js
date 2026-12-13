// A case of "thermite plugin test" for cloudflare.access.Application: a self-hosted application under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.Application("case", {
  name: "thermite-test-access-app",
  type: "self_hosted",
  domain: "thermite-test-access-app.dev.example.org",
  sessionDuration: "24h"
})

return { id: made.id }
