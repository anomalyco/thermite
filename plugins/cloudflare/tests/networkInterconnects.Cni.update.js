// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.networkInterconnects.Cni, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.networkInterconnects.Cni("case", {
  "account": "thermite-test-updated",
  "interconnect": "thermite-test",
  "magic": {
    "conduitName": "thermite-test-conduitname",
    "description": "thermite-test-description",
    "mtu": 1
  }
})

return { id: made.id }
