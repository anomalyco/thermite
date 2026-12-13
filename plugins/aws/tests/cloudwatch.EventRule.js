// A case: a scheduled rule and a target on it: a queue.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const queue = aws.sqs.Queue("target", { tags: { "thermite:test": "true" } })
const rule = aws.cloudwatch.EventRule("rule", { scheduleExpression: "rate(1 day)", state: "DISABLED", description: "made by thermite's tests", tags: { "thermite:test": "true" } })

aws.cloudwatch.EventTarget("target", { rule: rule.name, arn: queue.arn, input: JSON.stringify({ from: "thermite" }) })

return { rule: rule.arn }
