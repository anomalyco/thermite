const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const topic = aws.sns.Topic("topic", { displayName: "thermite updated", tags: { "thermite:test": "true", "thermite:case": "sns" } })
const queue = aws.sqs.Queue("inbox", { tags: { "thermite:test": "true" } })

aws.sns.TopicSubscription("subscription", { topic: topic.arn, protocol: "sqs", endpoint: queue.arn, rawMessageDelivery: false })

return { topic: topic.arn }
