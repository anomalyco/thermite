// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.dns.ZoneTransfersTsig, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const secretSecret = random.Password("secret", { length: 32 }).result

const made = cloudflare.dns.ZoneTransfersTsig("case", {
  "algo": "hmac-sha512.-updated",
  "secret": secretSecret
})

return { id: made.id }
