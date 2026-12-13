// A case of "thermite plugin test" for cloudflare.r2.BucketCors.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", { name: "thermite-test-cors-bucket" })

const made = cloudflare.r2.BucketCors("case", {
  bucketName: bucket.name,
  rules: [
    {
      id: "thermite-test-rule",
      allowed: {
        methods: ["GET", "PUT"],
        origins: ["https://dev.example.org"],
        headers: ["content-type"]
      },
      exposeHeaders: ["etag"],
      maxAgeSeconds: 7200
    }
  ]
})

return {}
