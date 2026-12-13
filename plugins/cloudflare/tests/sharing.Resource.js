// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.sharing.Resource, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentShare = cloudflare.sharing.Share("parentshare", {})

const made = cloudflare.sharing.Resource("case", {
  "shareId": parentShare.id,
  "meta": {},
  "resourceAccountId": "thermite-test",
  "resourceId": "0a679032-bbb2-4b7e-9acc-dd5c5cb27a17",
  "resourceType": "custom-ruleset"
})

return { id: made.id }
