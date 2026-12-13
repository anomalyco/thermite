// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.cws.BasicAuthSecret, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const random = thermite.plugin("thermite:random", {})
const parentBasicAuthCredential = cloudflare.cws.BasicAuthCredential("parentbasicauthcredential", {
  "username": "thermite-test-username"
})
const passwordSecret = random.Password("password", { length: 32 }).result

const made = cloudflare.cws.BasicAuthSecret("case", {
  "credentialId": parentBasicAuthCredential.id,
  "password": passwordSecret,
  "expiresAt": "thermite-test"
})

return { id: made.id }
