// A case of "thermite plugin test" for cloudflare.pipelines.Sink. It runs against the fake only: Cloudflare checks the
// R2 access key a sink is given against the bucket, so a live run needs a real key pair that the dev account doesn't hold.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", {})

const made = cloudflare.pipelines.Sink("case", {
  name: "thermite_test_sink",
  type: "r2",
  config: {
    accountId: "00000000000000000000000000000001",
    bucket: bucket.name,
    credentials: { accessKeyId: "0123456789abcdef0123456789abcdef", secretAccessKey: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" },
    path: "thermite-test",
  },
})

return { id: made.id }
