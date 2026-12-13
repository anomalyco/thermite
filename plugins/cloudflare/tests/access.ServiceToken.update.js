// A case of "thermite plugin test" for cloudflare.access.ServiceToken: a service token that is valid for a year.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.ServiceToken("case", {
  name: "thermite-test-service-token",
  duration: "8760h",
  enabled: false
})

return { id: made.id }
