// An SNS topic fans out to a queue. The queue's policy has to exist before the subscription, or SNS drops the
// first deliveries without telling anyone.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const topic = aws.sns.Topic("orders", {})
const queue = aws.sqs.Queue("orders-queue", {})
const grant = aws.sqs.QueuePolicy("orders-allow-sns", {
  queues: [queue.name],
  policy: {
    Statement: [{ Effect: "Allow", Principal: { Service: "sns.amazonaws.com" }, Action: "sqs:SendMessage", Resource: queue.arn, Condition: { ArnEquals: { "aws:SourceArn": topic.arn } } }],
  },
})
aws.sns.Subscription("orders-queue", { topicArn: topic.arn, endpoint: queue.arn, protocol: "sqs" }, { dependsOn: [grant] })

return { topic: topic.arn }
