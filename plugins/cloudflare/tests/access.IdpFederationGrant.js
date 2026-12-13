// A case of "thermite plugin test" for cloudflare.access.IdpFederationGrant: a grant that federates an identity provider.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const idp = cloudflare.access.IdentityProvider("idp", {
  name: "thermite-test-federation-idp",
  type: "github",
  config: { clientId: "thermite-test-client-id", clientSecret: "thermite-test-client-secret" }
})

const made = cloudflare.access.IdpFederationGrant("case", {
  idpId: idp.id
})

return { id: made.id }
