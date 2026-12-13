// A case: a queue thermite names, with a dead-letter queue.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const dead = aws.sqs.Queue("dead", { messageRetentionSeconds: 1209600, tags: { "thermite:test": "true" } })

const queue = aws.sqs.Queue("queue", {
  visibilityTimeoutSeconds: 60,
  delaySeconds: 0,
  redrivePolicy: JSON.stringify({ deadLetterTargetArn: dead.arn, maxReceiveCount: 5 }),
  tags: { "thermite:test": "true" },
})

return { url: queue.url, arn: queue.arn }
