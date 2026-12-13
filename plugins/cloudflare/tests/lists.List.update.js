const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.lists.List("case", {
  name: "thermite_test_list",
  kind: "ip",
  description: "thermite-test-description-updated",
})

return { id: made.id }
