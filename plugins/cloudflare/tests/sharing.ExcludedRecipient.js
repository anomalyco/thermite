// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.sharing.ExcludedRecipient, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentShare = cloudflare.sharing.Share("parentshare", {})

const made = cloudflare.sharing.ExcludedRecipient("case", {
  "shareId": parentShare.id
})

return { id: made.id }
