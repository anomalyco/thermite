// A case of "thermite plugin test" for cloudflare.access.Tag.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.Tag("case", {
  name: "thermite-test-access-tag",
})

return { id: made.id }
