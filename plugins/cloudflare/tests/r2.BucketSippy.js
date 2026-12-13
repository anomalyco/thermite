// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.r2.BucketSippy, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucketName = cloudflare.r2.Bucket("parent-bucket", {})

const made = cloudflare.r2.BucketSippy("case", {
  "bucketName": bucketName.name
})

return {}
