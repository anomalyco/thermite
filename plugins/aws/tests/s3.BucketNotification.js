// A case: a bucket that tells a queue of what is put in it, and the queue's dead letter queue.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const bucket = aws.s3.Bucket("notifying", { tags })
const dead = aws.sqs.Queue("undelivered", { tags })
const queue = aws.sqs.Queue("uploads", { tags })
const allowed = aws.sqs.QueuePolicy("uploads", {
  queueUrl: queue.url,
  policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "s3.amazonaws.com" }, Action: "sqs:SendMessage", Resource: queue.arn, Condition: { ArnEquals: { "aws:SourceArn": bucket.arn } } }] }),
})
aws.sqs.RedrivePolicy("uploads", { queueUrl: queue.url, redrivePolicy: JSON.stringify({ deadLetterTargetArn: dead.arn, maxReceiveCount: 4 }) })
aws.sqs.RedriveAllowPolicy("undelivered", { queueUrl: dead.url, redriveAllowPolicy: JSON.stringify({ redrivePermission: "byQueue", sourceQueueArns: [queue.arn] }) })
aws.s3.BucketNotification("notifying", { bucket: bucket.bucket, queues: [{ id: "uploads", queueArn: queue.arn, events: ["s3:ObjectCreated:*"] }] }, { dependsOn: [allowed] })

return {}
