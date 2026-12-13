// A case of "thermite plugin test" for cloudflare.accounts.Member. It invites a person, so it runs against the fake only.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.accounts.Member("case", {
  email: "thermite-test-member@example.com",
  roles: ["6d7047b281c27d12c1dd09f04c10480d"],
})

return { id: made.id }
