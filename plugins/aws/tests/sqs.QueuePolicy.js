// A case: a queue, and a policy that lets SNS send to it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const queue = aws.sqs.Queue("guarded", { tags: { "thermite:test": "true" } })
aws.sqs.QueuePolicy("guarded", {
  queueUrl: queue.url,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Sid: "sns", Effect: "Allow", Principal: { Service: "sns.amazonaws.com" }, Action: "sqs:SendMessage", Resource: queue.arn }] }),
})

return { queue: queue.url }
