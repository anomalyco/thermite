// A case of "thermite plugin test" for cloudflare.access.ShortLivedCertificate: the SSH certificate authority of a self-hosted application under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentApplication = cloudflare.access.Application("parentapplication", {
  name: "thermite-test-access-ca-app",
  type: "self_hosted",
  domain: "thermite-test-access-ca-app.dev.example.org",
  sessionDuration: "24h"
})

const made = cloudflare.access.ShortLivedCertificate("case", {
  appId: parentApplication.id
})

return { id: made.id }
