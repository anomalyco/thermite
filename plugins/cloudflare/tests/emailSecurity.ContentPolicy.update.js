// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.emailSecurity.ContentPolicy, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.emailSecurity.ContentPolicy("case", {
  "enabled": false,
  "pattern": "urgent.*verify.*account",
  "targets": [
    "SUBJECT"
  ]
})

return { id: made.id }
