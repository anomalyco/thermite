// A case: a topic, and a queue subscribed to it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const topic = aws.sns.Topic("topic", { displayName: "thermite", tags: { "thermite:test": "true" } })
const queue = aws.sqs.Queue("inbox", { tags: { "thermite:test": "true" } })

aws.sns.TopicSubscription("subscription", { topic: topic.arn, protocol: "sqs", endpoint: queue.arn, rawMessageDelivery: true })

return { topic: topic.arn }
