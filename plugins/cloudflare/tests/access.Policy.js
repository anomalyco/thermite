// A case of "thermite plugin test" for cloudflare.access.Policy: a reusable allow policy for one email address.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.Policy("case", {
  name: "thermite-test-access-policy",
  decision: "allow",
  include: [{ email: { email: "thermite-test@dev.example.org" } }],
  sessionDuration: "24h"
})

return { id: made.id }
