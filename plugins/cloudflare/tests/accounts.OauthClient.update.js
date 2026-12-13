// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.accounts.OauthClient, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.accounts.OauthClient("case", {
  "grantTypes": [
    "authorization_code"
  ],
  "redirectUris": [
    "https://example.com/callback"
  ],
  "responseTypes": [
    "code"
  ],
  "scopes": [
    "account.read"
  ],
  "tokenEndpointAuthMethod": "client_secret_post",
  "clientUri": "thermite-test-updated"
})

return { id: made.id }
