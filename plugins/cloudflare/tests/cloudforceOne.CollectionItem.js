// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.cloudforceOne.CollectionItem, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentCollection = cloudflare.cloudforceOne.Collection("parentcollection", {})

const made = cloudflare.cloudforceOne.CollectionItem("case", {
  "collectionId": parentCollection.id,
  "data": {
    "name": "thermite-test-cloudforce-one-collections-item"
  }
})

return { id: made.id }
