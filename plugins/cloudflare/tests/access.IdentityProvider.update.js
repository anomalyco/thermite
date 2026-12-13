// A case of "thermite plugin test" for cloudflare.access.IdentityProvider: a one-time PIN identity provider.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.IdentityProvider("case", {
  name: "thermite-test-access-idp-renamed",
  type: "onetimepin",
  config: {}
})

return { id: made.id }
