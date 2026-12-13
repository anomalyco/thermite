// A queue, its dead-letter queue, a worker, and a policy for exactly those two queues.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

const dead = aws.sqs.Queue("payments-dlq", {})
const queue = aws.sqs.Queue("payments", {
  // A pending ARN inside a JSON string is still data: the string keeps its parts.
  redrivePolicy: JSON.stringify({ deadLetterTargetArn: dead.arn, maxReceiveCount: 3 }),
  visibilityTimeout: 60,
})

const role = aws.iam.Role("worker", { service: "lambda.amazonaws.com" })
aws.iam.RolePolicy("worker-sqs", {
  role: role.name,
  policy: {
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Action: ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource: [queue.arn, dead.arn] }],
  },
})
const worker = aws.lambda.Function("worker", { code: thermite.asset("./worker"), runtime: "nodejs24.x", handler: "index.handler", role: role.arn })

// A fresh queue and a fresh role take a moment to be usable: the mapping retries the errors its type declares
// as transient.
aws.lambda.EventSourceMapping(
  "payments-esm",
  { functionName: worker.name, eventSourceArn: queue.arn, batchSize: 10 },
  { retry: { attempts: 6 } },
)

return { queueUrl: queue.url }
