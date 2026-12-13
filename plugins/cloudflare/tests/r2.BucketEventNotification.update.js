// A case of "thermite plugin test" for cloudflare.r2.BucketEventNotification: a bucket's object events delivered to a queue. Its update changes the rule's actions in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const bucket = cloudflare.r2.Bucket("parent-bucket", {})

const queue = cloudflare.queues.Queue("parent-queue", {})

const made = cloudflare.r2.BucketEventNotification("case", {
  bucketName: bucket.name,
  queueId: queue.id,
  rules: [{ actions: ["PutObject","DeleteObject"], prefix: "thermite-test/" }],
})

return {}
