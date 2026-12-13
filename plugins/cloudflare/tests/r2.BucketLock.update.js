// A case of "thermite plugin test" for cloudflare.r2.BucketLock.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", { name: "thermite-test-lock-bucket" })

const made = cloudflare.r2.BucketLock("case", {
  bucketName: bucket.name,
  rules: [
    {
      id: "thermite-test-rule",
      enabled: true,
      prefix: "locked/",
      condition: { type: "Age", maxAgeSeconds: 172800 }
    }
  ]
})

return {}
