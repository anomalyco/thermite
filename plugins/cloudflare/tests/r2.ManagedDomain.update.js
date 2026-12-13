// A case of "thermite plugin test" for cloudflare.r2.ManagedDomain.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", { name: "thermite-test-managed-domain" })

const made = cloudflare.r2.ManagedDomain("case", {
  bucketName: bucket.name,
  enabled: false
})

return {}
