// A case of "thermite plugin test" for cloudflare.r2.DataCatalog.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", { name: "thermite-test-catalog-bucket" })

const made = cloudflare.r2.DataCatalog("case", {
  bucketName: bucket.name
})

return {}
