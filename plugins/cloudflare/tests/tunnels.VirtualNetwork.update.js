// A case of "thermite plugin test" for cloudflare.tunnels.VirtualNetwork.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.tunnels.VirtualNetwork("case", {
  name: "thermite-test-vnet",
  comment: "thermite-test-comment-updated",
  isDefaultNetwork: false
})

return { id: made.id }
