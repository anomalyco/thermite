// A case of "thermite plugin test" for cloudflare.r2.BucketLifecycle.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", { name: "thermite-test-lifecycle" })

const made = cloudflare.r2.BucketLifecycle("case", {
  bucketName: bucket.name,
  rules: [
    {
      id: "expire-tmp",
      enabled: true,
      conditions: { prefix: "tmp/" },
      deleteObjectsTransition: { condition: { type: "Age", maxAge: 172800 } }
    }
  ]
})

return {}
