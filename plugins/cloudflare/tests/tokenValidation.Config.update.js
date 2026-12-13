// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.tokenValidation.Config, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.tokenValidation.Config("case", {
  "zoneId": zone.id,
  "credentials": {
    "keys": [
      {
        "kid": "thermite-test",
        "alg": "RS256",
        "kty": "RSA"
      }
    ]
  },
  "description": "thermite-test-description-updated",
  "tokenSources": [
    "http.request.headers[\"x-auth\"][0]"
  ],
  "tokenType": "JWT"
})

return { id: made.id }
