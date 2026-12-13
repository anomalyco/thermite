// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.ddosProtection.TcpPrefix, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.ddosProtection.TcpPrefix("case", {
  "comment": "thermite-test-comment-updated",
  "excluded": true,
  "prefix": "192.0.2.0/24"
})

return { id: made.id }
