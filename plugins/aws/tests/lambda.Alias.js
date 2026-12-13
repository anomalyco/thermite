// A case: a function that works through a queue: an alias of it, its retries, and the mapping of the queue onto it.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const role = aws.iam.Role("worker", { assumeRolePolicy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }] }), tags })
const reads = aws.iam.RolePolicyAttachment("worker", { role: role.name, policyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole" })
const fn = aws.lambda.Function("worker", { role: role.arn, runtime: "nodejs22.x", handler: "index.handler", code: thermite.asset("./plugins/aws/tests/fn"), tags })
aws.lambda.Alias("live", { functionName: fn.name, functionVersion: "$LATEST", description: "the live one" })
aws.lambda.FunctionEventInvokeConfig("worker", { functionName: fn.name, maximumRetryAttempts: 1 })

const queue = aws.sqs.Queue("work", { visibilityTimeoutSeconds: 60, tags })
aws.lambda.EventSourceMapping("work", { functionName: fn.name, eventSourceArn: queue.arn, batchSize: 5 }, { dependsOn: [reads] })

return { function: fn.arn }
