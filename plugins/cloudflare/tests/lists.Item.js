// A case of "thermite plugin test" for cloudflare.lists.Item.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentList = cloudflare.lists.List("parentlist", {
  name: "thermite_test_item_parent",
  kind: "ip",
})

const made = cloudflare.lists.Item("case", {
  listId: parentList.id,
  ip: "192.0.2.10",
  comment: "thermite-test-comment",
})

return { id: made.id }
