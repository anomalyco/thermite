// A case of "thermite plugin test" for cloudflare.access.Group.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.Group("case", {
  name: "thermite-test-access-group",
  include: [{ emailDomain: { domain: "dev.example.org" } }],
  exclude: [{ email: { email: "thermite-test@dev.example.org" } }],
})

return { id: made.id }
