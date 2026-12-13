// A case of "thermite plugin test" for cloudflare.access.ApplicationPolicy: an allow policy for one email address on a self-hosted application under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentApplication = cloudflare.access.Application("parentapplication", {
  name: "thermite-test-access-app-policy",
  type: "self_hosted",
  domain: "thermite-test-access-app-policy.dev.example.org",
  sessionDuration: "24h"
})

const made = cloudflare.access.ApplicationPolicy("case", {
  appId: parentApplication.id,
  name: "thermite-test-app-policy",
  decision: "allow",
  include: [{ email: { email: "thermite-test@dev.example.org" } }],
  sessionDuration: "12h"
})

return { id: made.id }
