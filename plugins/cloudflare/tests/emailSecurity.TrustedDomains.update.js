// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.emailSecurity.TrustedDomains, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.emailSecurity.TrustedDomains("case", {
  "isRecent": true,
  "isRegex": false,
  "isSimilarity": false,
  "pattern": "example.com",
  "comments": "thermite-test-comments-updated"
})

return { id: made.id }
