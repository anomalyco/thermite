// A case of "thermite plugin test" for cloudflare.accounts.Member. It invites a person, so it runs against the fake only.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.accounts.Member("case", {
  email: "thermite-test-member@example.com",
  roles: ["a2ebc5ca40bd47c819508e99ec1e9e22"],
})

return { id: made.id }
