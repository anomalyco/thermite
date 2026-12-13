const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const dead = aws.sqs.Queue("dead", { messageRetentionSeconds: 1209600, tags: { "thermite:test": "true" } })

const queue = aws.sqs.Queue("queue", {
  visibilityTimeoutSeconds: 90,
  delaySeconds: 5,
  redrivePolicy: JSON.stringify({ deadLetterTargetArn: dead.arn, maxReceiveCount: 3 }),
  tags: { "thermite:test": "true", "thermite:case": "sqs" },
})

return { url: queue.url, arn: queue.arn }
