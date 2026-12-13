// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.devices.Subnet, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.devices.Subnet("case", {
  "network": "100.64.0.0/12",
  "comment": "thermite-test-comment-updated"
})

return { id: made.id }
